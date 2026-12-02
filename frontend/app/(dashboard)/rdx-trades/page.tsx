import React from "react";
import { auth } from "@/auth";
import { RdxTradesView } from "@/components/dashboard/rdx-trades";

export default async function RdxTradesPage() {
  const session = await auth();

  return (
    <div className="flex h-full w-full min-w-0 max-w-full flex-col bg-background">
      <main className="flex-1 w-full min-w-0 p-4 md:p-6 lg:p-8 overflow-x-hidden overflow-y-auto">
        <RdxTradesView />
      </main>
    </div>
  );
}
