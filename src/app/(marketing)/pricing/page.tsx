import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const plans = [
  ["Free", "$0", "30 mins/month"],
  ["Creator", "$29", "10 hours/month"],
  ["Pro", "$99", "50 hours/month"],
  ["Agency", "Custom", "Unlimited processing"]
];

export default function PricingPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
      <h1 className="text-4xl font-semibold">Plans for every clipping workload</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Start with creator workflows, then scale into agency-grade bulk clipping and team accounts.
      </p>
      <div className="mt-10 grid gap-4 md:grid-cols-4">
        {plans.map(([name, price, limit]) => (
          <Card key={name}>
            <CardHeader>
              <CardTitle>{name}</CardTitle>
              <p className="text-3xl font-semibold">{price}</p>
              <p className="text-sm text-muted-foreground">{limit}</p>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm text-muted-foreground">
              {["AI clipping", "Subtitle rendering", "Social exports"].map((item) => (
                <span key={item} className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-primary" /> {item}
                </span>
              ))}
              <Button className="mt-4">Choose {name}</Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </main>
  );
}
