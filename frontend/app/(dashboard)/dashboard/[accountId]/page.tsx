import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getBrokerAccountById, getTradesForAccount } from "@/lib/actions";
import { AccountWorkspace } from "@/components/dashboard/account-workspace";

interface AccountWorkspacePageProps {
  params: Promise<{ accountId: string }>;
}

export default async function AccountWorkspacePage({ params }: AccountWorkspacePageProps) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/auth/login");
  }

  const { accountId } = await params;

  // Fetch account metadata and its associated trades
  const account = await getBrokerAccountById(accountId);
  if (!account) {
    redirect("/dashboard");
  }

  const trades = await getTradesForAccount(accountId);

  return (
    <div className="flex h-full w-full min-w-0 max-w-full flex-col bg-background">
      <main className="flex-1 w-full min-w-0 overflow-x-hidden overflow-y-auto">
        <AccountWorkspace account={account} initialTrades={trades} />
      </main>
    </div>
  );
}
