/**
 * V31 - a shared `?gem=<id>` link. The city page reads the param; this only FETCHES the gem by id and hands it to the one
 * GemDetails component, so the shared view and the card view cannot drift. An unknown id draws nothing.
 */
import { useQuery } from "@tanstack/react-query";
import { GemDetails } from "./GemDetails";
import { gemCuratorFullName } from "@/components/city-feed-card";

export function SharedGemDetails({
  city,
  gemId,
  onClose,
  onAdd,
}: {
  city: string;
  gemId: string;
  onClose: () => void;
  onAdd?: (item: any) => void;
}) {
  const { data } = useQuery<{ gems?: { data?: any[] } }>({
    queryKey: [`/api/discover/location/${city}`],
    enabled: !!city && !!gemId,
  });
  const gems = Array.isArray(data?.gems?.data) ? data!.gems!.data! : [];
  const gem = gems.find((g: any) => String(g?.id) === String(gemId));
  if (!gem) return null;
  return <GemDetails gem={gem} city={city} onAdd={onAdd} onClose={onClose} curatorName={gemCuratorFullName(gem)} />;
}
