import { signUpGamezAccount } from "@/lib/account-signup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return signUpGamezAccount(request, "developer");
}
