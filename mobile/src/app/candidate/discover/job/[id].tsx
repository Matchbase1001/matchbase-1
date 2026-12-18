import { useLocalSearchParams } from "expo-router";
import { JobDetail } from "@/components/candidate/job-detail";

export default function DiscoverJob() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <JobDetail id={id} applyHref={`/candidate/discover/apply/${id}`} />;
}
