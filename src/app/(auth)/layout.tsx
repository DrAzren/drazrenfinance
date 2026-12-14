import { BrandLockup } from "@/components/shell/brand";
import { Providers } from "@/components/providers";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <main className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
        <BrandLockup className="mb-8" />
        {children}
        <p className="mt-8 max-w-sm text-center text-[12px] leading-relaxed text-ink-3">
          Private and single-user. Your financial records stay in your own database; credentials are encrypted at rest.
        </p>
      </main>
    </Providers>
  );
}
