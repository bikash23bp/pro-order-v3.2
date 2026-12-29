import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Send, Loader2, MessageSquare } from "lucide-react";
import { sendCustomSms } from "@/lib/sms.functions";
import { SmsLogTable, TemplateManager } from "@/components/sms-tools";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/_app/sms")({
  head: () => ({ meta: [{ title: "SMS — OMS" }] }),
  component: SmsPanel,
});

function SmsPanel() {
  const sendSms = useServerFn(sendCustomSms);
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const onSend = async () => {
    if (!phone.trim() || !message.trim()) return;
    setSending(true);
    try {
      await sendSms({ data: { phone: phone.trim(), message: message.trim() } });
      toast.success("SMS sent");
      setMessage("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to send");
    } finally { setSending(false); }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">SMS Panel</h1>
        <p className="text-sm text-muted-foreground">Send custom SMS messages and review delivery history.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><MessageSquare className="h-4 w-4" />Compose</CardTitle>
          <CardDescription>Send a one-off SMS to any phone number.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2">
            <Label>Phone number</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+8801XXXXXXXXX" />
          </div>
          <div className="space-y-2">
            <Label>Message</Label>
            <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={1000} />
            <div className="text-xs text-muted-foreground text-right">{message.length}/1000</div>
          </div>
          <Button onClick={onSend} disabled={sending || !phone.trim() || !message.trim()}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Send SMS
          </Button>
        </CardContent>
      </Card>

      <TemplateManager />
      <SmsLogTable />
    </div>
  );
}
