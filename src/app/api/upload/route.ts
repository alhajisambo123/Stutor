import { NextRequest, NextResponse } from "next/server";
import sanityClient from "@/libs/sanity";
import { requireUser, rejectCrossOriginMutation } from "@/libs/apiSecurity";

const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const originError = rejectCrossOriginMutation(req);
  if (originError) return originError;

  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "A valid image file is required" }, { status: 400 });
    }
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      return NextResponse.json({ error: "Only JPEG, PNG, WebP and GIF images are allowed" }, { status: 415 });
    }
    if (file.size <= 0 || file.size > MAX_IMAGE_SIZE) {
      return NextResponse.json({ error: "Image must be between 1 byte and 5 MB" }, { status: 413 });
    }

    const safeFilename = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || "stutor-image";
    const uploaded = await sanityClient.assets.upload("image", file, { filename: safeFilename });

    return NextResponse.json({ url: uploaded.url }, { status: 201 });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json({ error: "Failed to upload image" }, { status: 500 });
  }
}
