import { redirect } from "next/navigation";
import { currentUser, userCount } from "@/lib/server/auth";
import { AuthForm } from "@/components/shell/auth-form";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if ((await userCount()) === 0) redirect("/setup");
  if (await currentUser()) redirect("/");
  return <AuthForm mode="login" />;
}
