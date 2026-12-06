
import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/libs/auth";

/** Require a valid NextAuth session for protected API operations. */
export async function requireUser() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return {
      userId: null,
      response: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }

  return { userId: session.user.id, response: null };
}

/** Require browser mutations to originate from this same application origin. */
export function rejectCrossOriginMutation(req: NextRequest) {
  const origin = req.headers.get("origin");

  if (!origin) {
    return NextResponse.json(
      { error: "Origin header is required" },
      { status: 403 }
    );
  }

  try {
    if (new URL(origin).origin !== req.nextUrl.origin) {
      return NextResponse.json(
        { error: "Cross-origin request rejected" },
        { status: 403 }
      );
    }
  } catch {
    return NextResponse.json(
      { error: "Invalid request origin" },
      { status: 403 }
    );
  }

  return null;
}













