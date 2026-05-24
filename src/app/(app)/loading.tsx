import { Card, CardContent } from "@/components/ui/card";

export default function Loading() {
  return (
    <main className="grid gap-4 p-4 sm:p-6 lg:p-8">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card key={index}>
          <CardContent className="p-5">
            <div className="h-5 w-1/3 animate-pulse rounded bg-secondary" />
            <div className="mt-4 h-20 animate-pulse rounded bg-secondary/70" />
          </CardContent>
        </Card>
      ))}
    </main>
  );
}
