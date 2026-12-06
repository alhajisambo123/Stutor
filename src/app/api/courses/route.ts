
import { NextRequest, NextResponse } from "next/server";
import sanityClient from "@/libs/sanity";
import { getCoursesByUserQuery } from "@/libs/sanityQueries";
import { requireUser, rejectCrossOriginMutation } from "@/libs/apiSecurity";
import { randomUUID } from "node:crypto";

const editableFields = [
  "name",
  "description",
  "mysession",
  "experience",
  "aboutme",
  "discount",
  "price",
  "type",
  "slug",
  "coverImage",
  "images",
  "contact",
] as const;

type EditableField = (typeof editableFields)[number];
type CourseUpdates = Partial<Record<EditableField, unknown>>;

function validateCourseFields(value: unknown): value is CourseUpdates {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const updates = value as Record<string, unknown>;
  const allowed = new Set<string>([...editableFields, "userId"]);

  if (Object.keys(updates).length === 0) {
    return false;
  }

  if (Object.keys(updates).some((key) => !allowed.has(key))) {
    return false;
  }

  if ("userId" in updates && typeof updates.userId !== "string") {
    return false;
  }

  if (
    "name" in updates &&
    (typeof updates.name !== "string" ||
      updates.name.trim().length < 2 ||
      updates.name.length > 50)
  ) {
    return false;
  }

  for (const field of [
    "description",
    "mysession",
    "experience",
    "aboutme",
    "contact",
  ] as const) {
    if (field in updates && typeof updates[field] !== "string") {
      return false;
    }

    if (
      typeof updates[field] === "string" &&
      (updates[field] as string).length > 5000
    ) {
      return false;
    }
  }

  if (
    "price" in updates &&
    (typeof updates.price !== "number" ||
      !Number.isFinite(updates.price) ||
      updates.price < 0)
  ) {
    return false;
  }

  if (
    "discount" in updates &&
    (typeof updates.discount !== "number" ||
      !Number.isFinite(updates.discount) ||
      updates.discount < 0)
  ) {
    return false;
  }

  if (
    "type" in updates &&
    !["Humanities", "Engineering", "Basic/Applied", "All", "Health"].includes(
      String(updates.type)
    )
  ) {
    return false;
  }

  return true;
}

// GET: A tutor may retrieve only their own courses.
export async function GET(req: NextRequest) {
  const auth = await requireUser();

  if (auth.response) {
    return auth.response;
  }

  try {
    const userId = req.nextUrl.searchParams.get("userId");

    if (!userId) {
      return NextResponse.json(
        { error: "Tutor ID is required" },
        { status: 400 }
      );
    }

    if (userId !== auth.userId) {
      return NextResponse.json(
        { error: "You may only access your own courses" },
        { status: 403 }
      );
    }

    const courses = await sanityClient.fetch(getCoursesByUserQuery, {
      userId,
    });

    return NextResponse.json(courses, { status: 200 });
  } catch (error) {
    console.error("Error fetching tutor courses:", error);

    return NextResponse.json(
      { error: "Failed to fetch courses" },
      { status: 500 }
    );
  }
}

// POST: Create a course owned by the authenticated user.
export async function POST(req: NextRequest) {
  const auth = await requireUser();

  if (auth.response) {
    return auth.response;
  }

  const originError = rejectCrossOriginMutation(req);

  if (originError) {
    return originError;
  }

  try {
    const data: unknown = await req.json();

    if (!validateCourseFields(data)) {
      return NextResponse.json(
        { error: "Invalid course data or unsupported fields" },
        { status: 400 }
      );
    }

    const input = data as Record<string, unknown>;

    if (
      typeof input.userId === "string" &&
      input.userId !== auth.userId
    ) {
      return NextResponse.json(
        { error: "Tutor ID does not match the authenticated user" },
        { status: 403 }
      );
    }

    // Remove userId supplied by the client.
    // The authenticated user's ID is used as the course owner below.
    const courseFields = { ...input };
    delete courseFields.userId;

    if (
      typeof input.name !== "string" ||
      typeof input.price !== "number"
    ) {
      return NextResponse.json(
        { error: "Course name and price are required" },
        { status: 400 }
      );
    }

    const coverImage =
      input.coverImage && typeof input.coverImage === "object"
        ? {
            ...(input.coverImage as Record<string, unknown>),
            _key:
              (input.coverImage as Record<string, unknown>)._key ||
              randomUUID(),
          }
        : undefined;

    const images = Array.isArray(input.images)
      ? input.images.map((image) => {
          if (
            !image ||
            typeof image !== "object" ||
            typeof (image as Record<string, unknown>).url !== "string"
          ) {
            throw new Error("Invalid image entry");
          }

          const item = image as Record<string, unknown>;

          return {
            url: item.url,
            _key:
              typeof item._key === "string"
                ? item._key
                : randomUUID(),
          };
        })
      : [];

    const newCourse = {
      _type: "course",
      tutor: {
        _type: "reference",
        _ref: auth.userId,
      },
      ...courseFields,
      coverImage,
      images,
    };

    const created = await sanityClient.create(newCourse);

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error("Error creating course:", error);

    return NextResponse.json(
      { error: "Failed to create course" },
      { status: 400 }
    );
  }
}

// PATCH: Update only allow-listed fields on a course owned by the requester.
export async function PATCH(req: NextRequest) {
  const auth = await requireUser();

  if (auth.response) {
    return auth.response;
  }

  const originError = rejectCrossOriginMutation(req);

  if (originError) {
    return originError;
  }

  try {
    const body: unknown = await req.json();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      );
    }

    const { courseId, updates } = body as {
      courseId?: unknown;
      updates?: unknown;
    };

    if (
      typeof courseId !== "string" ||
      !/^[-a-zA-Z0-9_]+$/.test(courseId) ||
      !validateCourseFields(updates)
    ) {
      return NextResponse.json(
        { error: "Course ID and valid updates are required" },
        { status: 400 }
      );
    }

    const existingCourse = await sanityClient.fetch<{
      _id: string;
      tutor?: { _ref?: string };
    }>(
      `*[_type == "course" && _id == $courseId][0]{_id, tutor}`,
      { courseId }
    );

    if (!existingCourse) {
      return NextResponse.json(
        { error: "Course not found" },
        { status: 404 }
      );
    }

    if (existingCourse.tutor?._ref !== auth.userId) {
      return NextResponse.json(
        { error: "You may only update your own courses" },
        { status: 403 }
      );
    }

    const safeUpdates = {
      ...(updates as Record<string, unknown>),
    };

    if ("userId" in safeUpdates) {
      if (safeUpdates.userId !== auth.userId) {
        return NextResponse.json(
          { error: "Tutor ID does not match the authenticated user" },
          { status: 403 }
        );
      }

      delete safeUpdates.userId;
    }

    if (Object.keys(safeUpdates).length === 0) {
      return NextResponse.json(
        { error: "No editable fields supplied" },
        { status: 400 }
      );
    }

    const updatedCourse = await sanityClient
      .patch(courseId)
      .set(safeUpdates)
      .commit();

    return NextResponse.json(updatedCourse, { status: 200 });
  } catch (error) {
    console.error("Error updating course:", error);

    return NextResponse.json(
      { error: "Failed to update course" },
      { status: 400 }
    );
  }
}
