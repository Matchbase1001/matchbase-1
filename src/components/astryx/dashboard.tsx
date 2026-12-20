"use client";

import type { ReactNode } from "react";
import { useTransition } from "react";
import NextLink from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, BriefcaseBusiness, CalendarDays, CircleCheck, CircleDashed, Inbox, MessageSquareText, Plus, Timer } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, pixel, proportional } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import { FunnelBars, StackedOutcomeBar } from "@/components/employer/kpi";
import { MatchbaseAstryxTheme } from "./matchbase-theme";

/** Everything the Today page shows, already counted and formatted on the server. */
export interface AstryxDashboardProps {
  title: string;
  description: string;
  jobFilter: { value: string; options: { value: string; label: string }[] };
  periodFilter: { value: string; options: { value: string; label: string }[] };
  canCreateJob: boolean;
  verification: { label: string; description: string; href: string } | null;
  isWelcome: boolean;
  tasks: { id: string; isUrgent: boolean; kind: string; title: string; detail: string; href: string; actionLabel: string }[];
  kpis: { label: string; value: string; hint?: string; icon: KpiIcon; tone: KpiTone; href?: string }[];
  funnel: { label: string; count: number }[];
  outcomes: { meets: number; insufficient: number; needsReview: number; doesNotMeet: number };
  clarificationRate: string;
  sources: { label: string; count: string; percent: number }[];
  vacancies: AstryxVacancyRow[];
  clarifications: { id: string; href: string; name: string; question: string; meta: string }[];
  interviews: { id: string; name: string; when: string; jobTitle: string; status: string; statusVariant: "success" | "warning" | "neutral" }[];
  activity: { id: string; actor: string; action: string; detail?: string; when: string }[];
}

export type KpiIcon = "jobs" | "applications" | "meets" | "missing" | "review" | "interviews";
type KpiTone = "neutral" | "success" | "warning" | "accent";

export type AstryxVacancyRow = {
  id: string;
  title: string;
  location: string;
  applications: number;
  newLast7d: number;
  meets: number;
  missing: number;
  shortlisted: number;
};

const KPI_ICONS: Record<KpiIcon, LucideIcon> = {
  jobs: BriefcaseBusiness,
  applications: Inbox,
  meets: CircleCheck,
  missing: CircleDashed,
  review: MessageSquareText,
  interviews: CalendarDays,
};
const KPI_ICON_COLOR: Record<KpiTone, "accent" | "success" | "warning" | "secondary"> = { neutral: "secondary", success: "success", warning: "warning", accent: "accent" };

/**
 * The employer Today page. `hero` is the navy summary panel, which stays a
 * Matchbase component so it matches the sidebar.
 */
export function AstryxDashboard({ hero, ...props }: AstryxDashboardProps & { hero: ReactNode }) {
  return (
    <MatchbaseAstryxTheme>
      <Dashboard {...props} hero={hero} />
    </MatchbaseAstryxTheme>
  );
}

function Dashboard(props: AstryxDashboardProps & { hero: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [navigating, startNavigation] = useTransition();

  const setParam = (param: string, value: string | null) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value) next.set(param, value);
    else next.delete(param);
    const s = next.toString();
    startNavigation(() => router.push(s ? `${pathname}?${s}` : pathname, { scroll: false }));
  };

  const vacancyColumns: TableColumn<AstryxVacancyRow>[] = [
    {
      key: "title",
      header: "Job",
      width: proportional(3),
      renderCell: (r) => (
        <VStack gap={0}>
          <Link as={NextLink} href={`/employer/jobs/${r.id}`}>
            {r.title}
          </Link>
          <Text color="secondary" type="supporting">
            {r.location}
          </Text>
        </VStack>
      ),
    },
    { key: "applications", header: "Applications", width: pixel(130), align: "end", renderCell: (r) => <Num value={r.applications} /> },
    {
      key: "newLast7d",
      header: "New (7d)",
      width: pixel(110),
      align: "end",
      renderCell: (r) => (r.newLast7d ? <Badge variant="info" label={`+${r.newLast7d.toLocaleString()}`} /> : <Text color="secondary">—</Text>),
    },
    { key: "meets", header: "Meet essentials", width: pixel(140), align: "end", renderCell: (r) => <Num value={r.meets} /> },
    { key: "missing", header: "Missing info", width: pixel(120), align: "end", renderCell: (r) => <Num value={r.missing} /> },
    { key: "shortlisted", header: "Shortlisted", width: pixel(120), align: "end", renderCell: (r) => <Num value={r.shortlisted} /> },
  ];

  return (
    <VStack gap={6}>
      <HStack gap={3} vAlign="end" wrap="wrap">
        <StackItem size="fill">
          <VStack gap={1}>
            <Text color="accent" weight="medium">
              Hiring
            </Text>
            <Heading level={1}>{props.title}</Heading>
            <Text color="secondary">{props.description}</Text>
          </VStack>
        </StackItem>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Selector
            label="Filter by job"
            isLabelHidden
            variant="secondary"
            value={props.jobFilter.value || "__all"}
            options={props.jobFilter.options.map((o) => ({ value: o.value || "__all", label: o.label }))}
            onChange={(v) => setParam("job", v && v !== "__all" ? v : null)}
            isDisabled={navigating}
          />
          <Selector
            label="Time period"
            isLabelHidden
            variant="secondary"
            value={props.periodFilter.value}
            options={props.periodFilter.options}
            onChange={(v) => setParam("days", v)}
            isDisabled={navigating}
          />
          {props.canCreateJob ? <Button label="New job" variant="primary" icon={<Icon icon={Plus} size="sm" />} as={NextLink} href="/employer/jobs/new" /> : null}
        </HStack>
      </HStack>

      {props.verification ? (
        <div data-testid="verification-pending-banner">
          <Banner
            status="warning"
            title={props.verification.label}
            description={props.verification.description}
            collapsible={false}
            endContent={<Button label="Verify your business" variant="secondary" size="sm" as={NextLink} href={props.verification.href} />}
          />
        </div>
      ) : null}

      {props.isWelcome ? (
        <Banner
          status="info"
          title="Welcome to your workspace"
          description="Create your first vacancy, define essential and preferred requirements, then share the application link."
          collapsible={false}
          endContent={<Button label="Create your first job" variant="primary" size="sm" as={NextLink} href="/employer/jobs/new" />}
        />
      ) : null}

      {props.hero}

      <Card padding={5}>
        <VStack gap={3}>
          <SectionTitle title="Today — what needs you" description="Shifts at risk, starters to help, time to approve and what blocks the next pay run. One row, one next action." />
          {props.tasks.length === 0 ? (
            <Text color="secondary">Nothing needs attention right now. New gaps, proposals, timesheets and pay blockers will appear here as they happen.</Text>
          ) : (
            <List hasDividers edge="flush">
              {props.tasks.map((task) => (
                <ListItem
                  key={task.id}
                  startContent={<Badge variant={task.isUrgent ? "error" : "neutral"} label={task.kind} />}
                  label={task.title}
                  description={task.detail}
                  endContent={<Button label={task.actionLabel} variant="secondary" size="sm" as={NextLink} href={task.href} />}
                />
              ))}
            </List>
          )}
        </VStack>
      </Card>

      <Grid columns={{ minWidth: 170, max: 6 }} gap={3}>
        {props.kpis.map((k) => (
          <KpiCard key={k.label} {...k} />
        ))}
      </Grid>

      <Grid columns={{ minWidth: 380, max: 2 }} gap={6}>
        <Card padding={5}>
          <VStack gap={4}>
            <SectionTitle title="Recruitment funnel" description="Applications that reached each stage in the selected period." />
            {props.funnel.some((f) => f.count) ? (
              <FunnelBars data={props.funnel} />
            ) : (
              <EmptyState title="No applications in this period" description="Share your application link or import applicants to get started." isCompact />
            )}
          </VStack>
        </Card>
        <Card padding={5}>
          <VStack gap={5}>
            <SectionTitle title="Essential requirements" description="Stage 1 of matching. Missing information is never counted as a failure." />
            <StackedOutcomeBar counts={props.outcomes} />
            <Card variant="muted" padding={3}>
              <VStack gap={0.5}>
                <Text weight="medium" type="supporting">
                  Clarification response rate
                </Text>
                <Text color="secondary" type="supporting">
                  {props.clarificationRate}
                </Text>
              </VStack>
            </Card>
            <VStack gap={2}>
              <Text weight="medium" type="supporting">
                Top sources
              </Text>
              {props.sources.map((s) => (
                <HStack key={s.label} gap={3} vAlign="center">
                  <div style={{ width: 112 }}>
                    <Text color="secondary" type="supporting" maxLines={1}>
                      {s.label}
                    </Text>
                  </div>
                  <StackItem size="fill">
                    <ProgressBar label={`${s.label} share of applications`} isLabelHidden value={s.percent} variant="neutral" />
                  </StackItem>
                  <div style={{ width: 56, textAlign: "end" }}>
                    <Text type="supporting" hasTabularNumbers>
                      {s.count}
                    </Text>
                  </div>
                </HStack>
              ))}
            </VStack>
          </VStack>
        </Card>
      </Grid>

      <Card padding={0}>
        <VStack gap={0}>
          <HStack gap={3} vAlign="center" padding={5}>
            <StackItem size="fill">
              <SectionTitle title="Active vacancies" description="All-time applications per open job, with live matching outcomes." />
            </StackItem>
            <Button label="All jobs" variant="ghost" size="sm" endContent={<Icon icon={ArrowRight} size="sm" />} as={NextLink} href="/employer/jobs" />
          </HStack>
          <Table
            data={props.vacancies}
            columns={vacancyColumns}
            idKey="id"
            density="balanced"
            hasHover
            emptyState={<EmptyState title="No open jobs" description="Publish a job to see it here." isCompact />}
          />
        </VStack>
      </Card>

      <Grid columns={{ minWidth: 300, max: 3 }} gap={6}>
        <Card padding={5}>
          <VStack gap={3}>
            <SectionTitle title="Clarification queue" description="Waiting on candidates, soonest due first." />
            {props.clarifications.length === 0 ? (
              <Text color="secondary">No pending clarifications.</Text>
            ) : (
              <List edge="flush" density="compact">
                {props.clarifications.map((c) => (
                  <ListItem
                    key={c.id}
                    label={
                      <Link as={NextLink} href={c.href}>
                        {c.name}
                      </Link>
                    }
                    description={
                      <VStack gap={0}>
                        <Text color="secondary" type="supporting" maxLines={1}>
                          “{c.question}”
                        </Text>
                        <Text color="secondary" type="supporting">
                          {c.meta}
                        </Text>
                      </VStack>
                    }
                  />
                ))}
              </List>
            )}
          </VStack>
        </Card>
        <Card padding={5}>
          <VStack gap={3}>
            <SectionTitle title="Upcoming interviews" description="Calendar sync isn’t connected; times are tracked here." />
            {props.interviews.length === 0 ? (
              <Text color="secondary">Nothing scheduled.</Text>
            ) : (
              <List edge="flush" density="compact">
                {props.interviews.map((i) => (
                  <ListItem
                    key={i.id}
                    align="start"
                    startContent={<Icon icon={Timer} size="sm" color="secondary" />}
                    label={i.name}
                    description={
                      <VStack gap={1}>
                        <Text color="secondary" type="supporting">
                          {i.when} · {i.jobTitle}
                        </Text>
                        <HStack gap={0}>
                          <Badge variant={i.statusVariant} label={i.status} />
                        </HStack>
                      </VStack>
                    }
                  />
                ))}
              </List>
            )}
          </VStack>
        </Card>
        <Card padding={5}>
          <VStack gap={3}>
            <SectionTitle title="Recent activity" description="From the organisation audit log." />
            {props.activity.length === 0 ? (
              <Text color="secondary">No activity yet.</Text>
            ) : (
              <List edge="flush" density="compact">
                {props.activity.map((a) => (
                  <ListItem
                    key={a.id}
                    label={
                      <Text type="supporting">
                        <Text type="supporting" weight="medium">
                          {a.actor}
                        </Text>{" "}
                        <Text type="supporting" color="secondary">
                          {a.action}
                        </Text>
                      </Text>
                    }
                    description={
                      <VStack gap={0}>
                        {a.detail ? (
                          <Text color="secondary" type="supporting" maxLines={1}>
                            {a.detail}
                          </Text>
                        ) : null}
                        <Text color="secondary" type="supporting">
                          {a.when}
                        </Text>
                      </VStack>
                    }
                  />
                ))}
              </List>
            )}
          </VStack>
        </Card>
      </Grid>
    </VStack>
  );
}

function SectionTitle({ title, description }: { title: string; description: string }) {
  return (
    <VStack gap={0.5}>
      <Heading level={2}>{title}</Heading>
      <Text color="secondary" type="supporting">
        {description}
      </Text>
    </VStack>
  );
}

function Num({ value }: { value: number }) {
  return <Text hasTabularNumbers>{value.toLocaleString()}</Text>;
}

function KpiCard({ label, value, hint, icon, tone, href }: AstryxDashboardProps["kpis"][number]) {
  const body = (
    <VStack gap={1}>
      <HStack gap={2} vAlign="center">
        <Icon icon={KPI_ICONS[icon]} size="sm" color={KPI_ICON_COLOR[tone]} />
        <Text color="secondary" type="supporting">
          {label}
        </Text>
      </HStack>
      <Text type="display-3" hasTabularNumbers>
        {value}
      </Text>
      {hint ? (
        <Text color="secondary" type="supporting" maxLines={1}>
          {hint}
        </Text>
      ) : null}
    </VStack>
  );
  return href ? (
    <ClickableCard label={`${label}: ${value}`} href={href} padding={4}>
      {body}
    </ClickableCard>
  ) : (
    <Card padding={4}>{body}</Card>
  );
}
