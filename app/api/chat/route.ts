import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { getCurrentUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { getClientIp } from "@/lib/clientIp";

const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_ENTRIES = 40;
const HISTORY_USED_IN_PROMPT = 20;
const MAX_HISTORY_TEXT_LENGTH = 4000;
const MAX_BLOCKS = 25;
const MAX_FIELD_VALUE_LENGTH = 120;
const USER_MAX_REQUESTS = 5;
const USER_WINDOW_MS = 60 * 1000;
const IP_MAX_REQUESTS = 10;
const IP_WINDOW_MS = 60 * 1000;

// All client-supplied context is validated at the boundary and sanitized
// again before being interpolated into the system prompt, so hostile input
// cannot bloat the prompt or inject prompt structure.
const chatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Message is required")
    .max(MAX_MESSAGE_LENGTH),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "model"]),
        text: z.string().max(MAX_HISTORY_TEXT_LENGTH),
      }),
    )
    .max(MAX_HISTORY_ENTRIES)
    .default([]),
  blocks: z.array(z.unknown()).max(MAX_BLOCKS).default([]),
  projectSettings: z.record(z.string(), z.unknown()).default({}),
  metrics: z.record(z.string(), z.unknown()).default({}),
});

function safeNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "string" ? Number.parseFloat(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

function safeText(value: unknown, maxLength: number): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value)
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, maxLength);
}

const BASE_SYSTEM_PROMPT = `You are a real estate investment analysis assistant embedded in a property analysis tool.
You have access to the user's current property setup (blocks, settings, and calculated metrics) shown below.
Use this context to give specific, actionable advice about their investment strategy.
Be extremely concise — 2 to 4 sentences maximum unless the user explicitly asks for more detail.
No bullet lists, no headers, no preamble. Get straight to the point.
When referencing numbers, use the exact values from the context provided.
Only discuss real estate investing topics.`;

function buildSystemPrompt(
  blocks: unknown[],
  projectSettings: Record<string, unknown>,
  metrics: Record<string, unknown>,
): string {
  const blockSummary = blocks
    .map((b, i) => {
      if (!b || typeof b !== "object") return null;
      const block = b as Record<string, unknown>;
      const data =
        block.data && typeof block.data === "object"
          ? (block.data as Record<string, unknown>)
          : {};
      const fields = Object.entries(data)
        .filter(
          ([, v]) =>
            v !== "" && v !== null && v !== undefined && typeof v !== "object",
        )
        .map(
          ([k, v]) =>
            `  ${safeText(k, 40)}: ${safeText(v, MAX_FIELD_VALUE_LENGTH)}`,
        )
        .join("\n");
      return `Block ${i + 1} (${safeText(block.type, 20)}):\n${fields}`;
    })
    .filter((s): s is string => s !== null)
    .join("\n\n");

  const settingsSummary = `Project Settings:
  Analysis years: ${Math.round(safeNumber(projectSettings.years, 30))}
  Cash strategy: ${safeText(projectSettings.cashStrategy, 20) || "profit"}
  Ideal cash holding balance: $${safeNumber(projectSettings.idealCashHoldingBalance)}
  Estimated home appreciation rate: ${safeNumber(projectSettings.estimatedHomeAppreciationRate)}%
  Purchase date: ${safeText(projectSettings.purchaseDate, 30)}`;

  const fmt = (n: number) => n.toFixed(2);
  const rawPayoff = metrics.timeToPayOffLoan;
  const metricsSummary = `Calculated Metrics:
  ROI: ${fmt(safeNumber(metrics.roi))}%
  Annualized ROI: ${fmt(safeNumber(metrics.annualizedRoi))}%
  Cash-on-Cash Return: ${fmt(safeNumber(metrics.cashOnCashReturn))}%
  Cap Rate: ${fmt(safeNumber(metrics.capRate))}%
  Net Operating Income: $${fmt(safeNumber(metrics.netOperatingIncome))}
  Net Present Value: $${fmt(safeNumber(metrics.netPresentValue))}
  Total Profit: $${fmt(safeNumber(metrics.totalProfit))}
  Time to Pay Off Loan: ${rawPayoff === null || rawPayoff === undefined ? "N/A" : `${safeNumber(rawPayoff)} months`}`;

  return `${BASE_SYSTEM_PROMPT}

--- CURRENT PROPERTY CONTEXT ---
${settingsSummary}

${blockSummary}

${metricsSummary}
--- END CONTEXT ---`;
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  const ipLimit = checkRateLimit(`chat:ip:${ip}`, {
    maxRequests: IP_MAX_REQUESTS,
    windowMs: IP_WINDOW_MS,
  });
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.ceil(ipLimit.retryAfterMs / 1000)),
        },
      },
    );
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userLimit = checkRateLimit(`chat:user:${user.userId}`, {
    maxRequests: USER_MAX_REQUESTS,
    windowMs: USER_WINDOW_MS,
  });
  if (!userLimit.allowed) {
    const seconds = Math.ceil(userLimit.retryAfterMs / 1000);
    return NextResponse.json(
      { error: `Message limit reached. Try again in ${seconds}s.` },
      {
        status: 429,
        headers: { "Retry-After": String(seconds) },
      },
    );
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "AI service is not configured" },
      { status: 503 },
    );
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body" },
        { status: 400 },
      );
    }

    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message ?? "Invalid request" },
        { status: 400 },
      );
    }

    const { message, history, blocks, projectSettings, metrics } =
      parsed.data;

    const ai = new GoogleGenAI({ apiKey });

    const recentHistory = history.slice(-HISTORY_USED_IN_PROMPT);

    const contents = [
      ...recentHistory.map((h) => ({
        role: h.role,
        parts: [{ text: h.text }],
      })),
      {
        role: "user" as const,
        parts: [{ text: message }],
      },
    ];

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents,
      config: {
        systemInstruction: buildSystemPrompt(
          blocks,
          projectSettings,
          metrics,
        ),
      },
    });

    return NextResponse.json({ reply: response.text });
  } catch (error) {
    console.error("Chat API error:", error);
    return NextResponse.json(
      { error: "Failed to generate response" },
      { status: 500 },
    );
  }
}