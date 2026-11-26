import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getResearchEvidence } from "@/functions/research.functions";
import { useAuth } from "@/hooks/use-auth";
export function useResearchEvidence(enabled = true, refreshMs = 30000) {
  const { user } = useAuth();
  const read = useServerFn(getResearchEvidence);
  return useQuery({
    queryKey: ["research-evidence", user?.id],
    queryFn: () => read(),
    enabled: Boolean(user) && enabled,
    staleTime: 30000,
    refetchInterval: enabled ? refreshMs : false,
    refetchIntervalInBackground: true,
  });
}
export type ResearchData = Awaited<ReturnType<typeof getResearchEvidence>>;
