import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { hashPassword, generateToken } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { getClientIp } from "@/lib/clientIp";

// Deliberately generic: responding differently for existing emails would let
// attackers enumerate registered accounts.
const REGISTRATION_FAILED_MESSAGE =
  "Unable to create an account with these details.";

const registerSchema = z.object({
  email: z
    .string()
    .trim()
    .min(3)
    .max(254)
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  name: z.string().trim().max(100).optional(),
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const { allowed, retryAfterMs } = checkRateLimit(`register:${ip}`, {
    maxRequests: 5,
    windowMs: 60 * 60 * 1000,
  });
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many registration attempts. Please try again later." },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.ceil(retryAfterMs / 1000)),
        },
      },
    );
  }
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: REGISTRATION_FAILED_MESSAGE },
        { status: 400 },
      );
    }

    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        {
          error:
            firstIssue?.message ??
            "Email and password are required",
        },
        { status: 400 },
      );
    }

    const { email, password, name } = parsed.data;

    // Check if user already exists. The response is intentionally identical
    // to the generic failure path so registration cannot be used to
    // enumerate accounts.
    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: REGISTRATION_FAILED_MESSAGE },
        { status: 400 },
      );
    }

    // Hash password and create user
    const hashedPassword = await hashPassword(password);
    let user;
    try {
      user = await prisma.user.create({
        data: {
          email,
          password: hashedPassword,
          name,
        },
        select: {
          id: true,
          email: true,
          name: true,
          createdAt: true,
        },
      });
    } catch (error) {
      // Unique-constraint race: another request registered the same email
      // between the check above and this insert.
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        return NextResponse.json(
          { error: REGISTRATION_FAILED_MESSAGE },
          { status: 400 },
        );
      }
      throw error;
    }

    // Generate token and set cookie
    const token = await generateToken({ userId: user.id, email: user.email });

    // Create response with cookie
    const response = NextResponse.json(
      {
        message: "User created successfully",
        user,
      },
      { status: 201 },
    );

    // Set cookie directly on response
    response.cookies.set("auth-token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
      path: "/",
    });

    return response;
  } catch (error) {
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
