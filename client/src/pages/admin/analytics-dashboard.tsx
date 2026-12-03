import { Link, Redirect } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Eye, Users, MessageSquare, ThumbsUp, BookOpen, RefreshCcw, Settings } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

interface Overview {
  totals: {
    views: number;
    uniqueVisitors: number;
    stories: number;
    comments: number;
    accounts: number;
    likes: number;
    dislikes: number;
    likesShown: number;
    dislikesShown: number;
  };
  topStories: Array<{ id: number; title: string; slug: string; views: number; likes: number; dislikes: number; comments: number }>;
  last30Days: Array<{ date: string; comments: number; reactions: number; signups: number }>;
}

const n = (v: unknown) => Number(v ?? 0).toLocaleString();

/**
 * Admin analytics: only what the site actually records (story views, likes/dislikes,
 * comments, accounts). The old version asked the server for test endpoints that don't
 * exist, so it always showed an error, and its device/reading-time charts had no data.
 */
export default function AnalyticsDashboard() {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch, isFetching } = useQuery<Overview>({
    queryKey: ["/api/admin/analytics/overview"],
    queryFn: () => apiRequest<Overview>("/api/admin/analytics/overview"),
    enabled: !!user?.isAdmin,
    staleTime: 60 * 1000,
  });

  if (user && !user.isAdmin) return <Redirect to="/" />;

  const t = data?.totals;
  const cards = [
    { label: "Story views", value: t?.views, icon: Eye, note: "All time, across every story" },
    { label: "Stories published", value: t?.stories, icon: BookOpen },
    {
      label: "Likes",
      value: t?.likesShown,
      icon: ThumbsUp,
      note: t ? `${n(t.likes)} from readers since tracking began, plus the starting counts` : undefined,
    },
    { label: "Comments", value: t?.comments, icon: MessageSquare },
    { label: "Accounts", value: t?.accounts, icon: Users },
  ];
  const days = data?.last30Days ?? [];
  const maxDay = Math.max(1, ...days.map((d) => d.comments + d.reactions + d.signups));
  const activeDays = days.filter((d) => d.comments + d.reactions + d.signups > 0).length;

  return (
    <div className="container mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Analytics</h1>
          <p className="mt-1 text-muted-foreground">How readers are using the site.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCcw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/settings">
              <Settings className="mr-2 h-4 w-4" />
              Settings
            </Link>
          </Button>
        </div>
      </div>

      {isError ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="font-medium">Couldn't load analytics.</p>
            <p className="mt-1 text-sm text-muted-foreground">The server may be waking up. Try again in a moment.</p>
            <Button className="mt-4" variant="outline" onClick={() => refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            {cards.map(({ label, value, icon: Icon, note }) => (
              <Card key={label} className={label === "Story views" ? "col-span-2 md:col-span-1" : undefined}>
                <CardContent className="p-4">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {label}
                  </div>
                  {isLoading ? (
                    <Skeleton className="mt-2 h-8 w-16" />
                  ) : (
                    <div className="mt-1 text-2xl font-bold tabular-nums">{n(value)}</div>
                  )}
                  {note && !isLoading && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Most-read stories</CardTitle>
              <CardDescription>By views, with likes, dislikes and comments.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {isLoading ? (
                <Skeleton className="h-40 w-full" />
              ) : !data?.topStories.length ? (
                <p className="text-sm text-muted-foreground">No story views recorded yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Story</th>
                      <th className="py-2 px-3 text-right font-medium">Views</th>
                      <th className="py-2 px-3 text-right font-medium">Likes</th>
                      <th className="py-2 px-3 text-right font-medium">Dislikes</th>
                      <th className="py-2 pl-3 text-right font-medium">Comments</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topStories.map((s) => (
                      <tr key={s.id} className="border-b last:border-0">
                        <td className="py-2 pr-3">
                          <Link href={`/reader/${s.slug}`} className="font-medium hover:underline">
                            {s.title}
                          </Link>
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums">{n(s.views)}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{n(s.likes)}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{n(s.dislikes)}</td>
                        <td className="py-2 pl-3 text-right tabular-nums">{n(s.comments)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Last 30 days</CardTitle>
              <CardDescription>
                Likes and dislikes, comments and new accounts per day
                {!isLoading && ` (activity on ${activeDays} of 30 days)`}.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : (
                <>
                  <div className="flex h-32 items-end gap-[3px]" role="img" aria-label="Daily activity for the last 30 days">
                    {days.map((d) => {
                      const total = d.comments + d.reactions + d.signups;
                      return (
                        <div
                          key={d.date}
                          className="flex-1 rounded-t bg-primary/80"
                          style={{ height: `${Math.max(total ? 6 : 1, (total / maxDay) * 100)}%`, opacity: total ? 1 : 0.25 }}
                          title={`${d.date}: ${d.reactions} likes/dislikes, ${d.comments} comments, ${d.signups} new accounts`}
                        />
                      );
                    })}
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                    <span>{days[0]?.date}</span>
                    <span>Today</span>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <p className="text-xs text-muted-foreground">
            Not recorded by the site: views per day, devices and time spent reading. Add an analytics service if you need
            those.
          </p>
        </>
      )}
    </div>
  );
}
