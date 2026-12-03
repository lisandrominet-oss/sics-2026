import LoadingFrame, { HeaderSkeleton } from "@/components/ui/LoadingFrame";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <LoadingFrame width="max-w-7xl">
      <HeaderSkeleton withAction />
      <div className="rounded-xl border border-slate-200 bg-surface shadow-card">
        <div className="space-y-3 border-b border-slate-200 px-4 py-3">
          <Skeleton className="h-8 w-72 max-w-full rounded-lg" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
        <div className="px-4 py-2">
          <SkeletonRows silent rows={5} />
        </div>
      </div>
    </LoadingFrame>
  );
}
