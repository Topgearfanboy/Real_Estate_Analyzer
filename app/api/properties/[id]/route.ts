import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { toTitleCase } from "@/utils/formatting";
import type { Property, Block, ProjectSettings } from "@/types";

// Validation schema for property updates (partial — only present fields
// are updated). Blocks are structurally validated and count-limited; the
// per-block `data` payload is app-defined JSON.
const updatePropertySchema = z.object({
  name: z.string().trim().min(1, "Property name is required").max(100).optional(),
  zipCode: z.string().max(10).nullish(),
  county: z.string().max(100).nullish(),
  blocks: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        type: z.enum(["buy", "renovate", "refinance", "rent", "sell"]),
        data: z.record(z.string(), z.unknown()),
      }),
    )
    .max(25)
    .optional(),
  projectSettings: z.record(z.string(), z.unknown()).optional(),
});

// Reject oversized update payloads before parsing them.
const MAX_UPDATE_BODY_BYTES = 1_000_000; // 1 MB

// GET /api/properties/[id] - Get a single property
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const dbProperty = await prisma.property.findFirst({
      where: {
        id,
        userId: user.userId,
      },
    });

    if (!dbProperty) {
      return NextResponse.json(
        { error: "Property not found" },
        { status: 404 },
      );
    }

    const property: Property = {
      id: dbProperty.id,
      name: dbProperty.name,
      zipCode: dbProperty.zipCode || "",
      county: dbProperty.county || "",
      propertyTaxRate: dbProperty.propertyTaxRate ?? null,
      isActive: dbProperty.isActive ?? true,
      blocks: (dbProperty.blocks as Block[]) || [],
      projectSettings: {
        years: 30,
        cashStrategy: "profit",
        idealCashHoldingBalance: 10000,
        estimatedHomeAppreciationRate: 3,
        purchaseDate: new Date().toISOString().split("T")[0],
        ...(dbProperty.projectSettings as Partial<ProjectSettings>),
      },
      createdAt: dbProperty.createdAt.toISOString(),
      updatedAt: dbProperty.updatedAt.toISOString(),
    };

    return NextResponse.json({ property });
  } catch (error) {
    console.error("Error fetching property:", error);
    return NextResponse.json(
      { error: "Failed to fetch property" },
      { status: 500 },
    );
  }
}

// PUT /api/properties/[id] - Update a property
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const contentLength = Number(
      request.headers.get("content-length") ?? "0",
    );
    if (Number.isFinite(contentLength) && contentLength > MAX_UPDATE_BODY_BYTES) {
      return NextResponse.json(
        { error: "Request body too large" },
        { status: 413 },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = updatePropertySchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message ?? "Invalid input" },
        { status: 400 },
      );
    }
    const { name, zipCode, county, blocks, projectSettings } = parsed.data;

    const updateData: {
      name?: string;
      zipCode?: string | null;
      county?: string | null;
      blocks?: Block[];
      projectSettings?: ProjectSettings;
    } = {};

    if (name !== undefined) updateData.name = name;
    if (zipCode !== undefined)
      updateData.zipCode = zipCode?.trim().toLowerCase() || null;
    if (county !== undefined)
      updateData.county = county ? toTitleCase(county) : null;
    if (blocks !== undefined)
      updateData.blocks = blocks as unknown as Block[];
    if (projectSettings !== undefined)
      updateData.projectSettings =
        projectSettings as unknown as ProjectSettings;

    // Ownership-scoped write: the update only applies if the property still
    // belongs to this user, so the check and the write cannot diverge.
    const updateResult = await prisma.property.updateMany({
      where: { id, userId: user.userId },
      data: updateData,
    });

    if (updateResult.count === 0) {
      return NextResponse.json(
        { error: "Property not found" },
        { status: 404 },
      );
    }

    const dbProperty = await prisma.property.findFirst({
      where: { id, userId: user.userId },
    });

    if (!dbProperty) {
      return NextResponse.json(
        { error: "Property not found" },
        { status: 404 },
      );
    }

    const property: Property = {
      id: dbProperty.id,
      name: dbProperty.name,
      zipCode: dbProperty.zipCode || "",
      county: dbProperty.county || "",
      propertyTaxRate: dbProperty.propertyTaxRate ?? null,
      isActive: dbProperty.isActive ?? true,
      blocks: (dbProperty.blocks as Block[]) || [],
      projectSettings: {
        years: 30,
        cashStrategy: "profit",
        idealCashHoldingBalance: 10000,
        estimatedHomeAppreciationRate: 3,
        purchaseDate: new Date().toISOString().split("T")[0],
        ...(dbProperty.projectSettings as Partial<ProjectSettings>),
      },
      createdAt: dbProperty.createdAt.toISOString(),
      updatedAt: dbProperty.updatedAt.toISOString(),
    };

    return NextResponse.json({ property });
  } catch (error) {
    console.error("Error updating property:", error);
    return NextResponse.json(
      { error: "Failed to update property" },
      { status: 500 },
    );
  }
}

// DELETE /api/properties/[id] - Soft delete (mark as inactive)
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    // Soft delete (mark inactive) with an ownership-scoped write, so the
    // ownership check and the write cannot diverge.
    const deleteResult = await prisma.property.updateMany({
      where: { id, userId: user.userId },
      data: { isActive: false },
    });

    if (deleteResult.count === 0) {
      return NextResponse.json(
        { error: "Property not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting property:", error);
    return NextResponse.json(
      { error: "Failed to delete property" },
      { status: 500 },
    );
  }
}
