import { redirect } from "next/navigation";
import { userCount } from "@/lib/server/auth";
import { AuthForm } from "@/components/shell/auth-form";

export const metadata = { title: "Set up" };
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if ((await userCount()) > 0) redirect("/login");
  return <AuthForm mode="setup" />;
}
