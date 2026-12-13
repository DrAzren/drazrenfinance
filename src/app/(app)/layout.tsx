import { redirect } from "next/navigation";
import { currentUser, userCount } from "@/lib/server/auth";
import { Providers } from "@/components/providers";
import { AppShell } from "@/components/shell/app-shell";

export const dynamic = "force-dynamic";

/** Everything under this layout requires a signed-in session; data is fetched only through authenticated APIs. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect((await userCount()) === 0 ? "/setup" : "/login");
  return (
    <Providers>
      <AppShell>{children}</AppShell>
    </Providers>
  );
}
