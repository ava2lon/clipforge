import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { planUsage } from "@/lib/mock-data";

const limits = [
  ["Free", "30 mins/month"],
  ["Creator", "10 hours/month"],
  ["Pro", "50 hours/month"],
  ["Agency", "Unlimited"]
];

export default function BillingPage() {
  return (
    <main className="grid gap-6 p-4 sm:p-6 lg:p-8">
      <div>
        <h1 className="text-2xl font-semibold">Billing</h1>
        <p className="mt-2 text-muted-foreground">Stripe subscriptions, usage metering, invoices, and plan limits.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Current plan: {planUsage.plan}</CardTitle>
        </CardHeader>
        <CardContent>
          <Progress value={(planUsage.usedMinutes / planUsage.includedMinutes) * 100} />
          <p className="mt-3 text-sm text-muted-foreground">
            {planUsage.usedMinutes} of {planUsage.includedMinutes} included minutes used this month.
          </p>
        </CardContent>
      </Card>
      <section className="grid gap-4 md:grid-cols-4">
        {limits.map(([plan, limit]) => (
          <Card key={plan}>
            <CardHeader>
              <CardTitle>{plan}</CardTitle>
              <p className="text-sm text-muted-foreground">{limit}</p>
            </CardHeader>
            <CardContent>
              <p className="mb-4 flex items-center gap-2 text-sm">
                <CheckCircle2 className="h-4 w-4 text-primary" /> Usage metering
              </p>
              <Button variant={plan === planUsage.plan ? "secondary" : "default"} className="w-full">
                {plan === planUsage.plan ? "Active" : "Upgrade"}
              </Button>
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}
