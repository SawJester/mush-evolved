import { memo } from "react";
import type { SharedTrade } from "@mush2/shared";
import { DealList } from "./SignalConversation.tsx";
import { useSignalName } from "./Signals.tsx";
import "./settings.css";

/**
 * A merchant trade share in chat (sharedTrades.ts): the merchant's name, then its deals as the Com center lists them,
 * without the Deal! buttons. The deals are as they stood when shared; the message never changes after.
 */
export const TradeShareCard = memo(function TradeShareCard({ trade }: { trade: SharedTrade }) {
  const name = useSignalName(trade);
  return (
    <section className="trade-share" aria-label={name}>
      <strong className="trade-share-name">{name}</strong>
      <DealList deals={trade.deals} />
    </section>
  );
});
