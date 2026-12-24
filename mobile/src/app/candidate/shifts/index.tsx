import { Redirect } from "expo-router";
import { useEffect } from "react";
import { rememberArea } from "@/lib/area";

/** The Work tab opens the staff Work area and remembers it for next launch. */
export default function ShiftsRedirect() {
  useEffect(() => {
    void rememberArea("candidate", "work");
  }, []);
  return <Redirect href="/work/today" />;
}
