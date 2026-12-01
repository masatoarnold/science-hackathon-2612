import { useState, type FormEvent } from "react";
import { Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { SimulationPanel } from "@/components/SimulationPanel";
import "./index.css";

type Message = {
  id: number;
  content: string;
  sender: "bot" | "user";
};

const initialMessages: Message[] = [
  {
    id: 1,
    sender: "bot",
    content: "Hallo! Wobei kann ich dich heute unterstützen?",
  },
];

export function App() {
  const [messages, setMessages] = useState(initialMessages);
  const [message, setMessage] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const content = message.trim();
    if (!content) return;

    setMessages((currentMessages) => [
      ...currentMessages,
      { id: Date.now(), sender: "user", content },
    ]);
    setMessage("");
  }

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-7xl items-start gap-6 p-4 sm:p-6 lg:grid-cols-2">
      <Card className="flex h-[min(720px,calc(100vh-2rem))] min-w-0 w-full gap-0 overflow-hidden">
        <CardHeader className="border-b px-6 py-5">
          <CardTitle>Fusionbot</CardTitle>
        </CardHeader>

        <CardContent className="flex min-h-0 flex-1 flex-col p-0">
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-5" aria-live="polite">
            {messages.map((chatMessage) => (
              <div
                key={chatMessage.id}
                className={
                  chatMessage.sender === "user"
                    ? "max-w-[80%] self-end rounded-lg bg-primary px-4 py-3 text-sm text-primary-foreground"
                    : "max-w-[80%] self-start rounded-lg bg-muted px-4 py-3 text-sm"
                }
              >
                {chatMessage.content}
              </div>
            ))}
          </div>

          <form className="flex gap-3 border-t p-4" onSubmit={handleSubmit}>
            <Textarea
              aria-label="Nachricht"
              className="min-h-10 resize-none"
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Nachricht schreiben..."
              rows={1}
              value={message}
            />
            <Button aria-label="Nachricht senden" size="icon" type="submit">
              <Send />
            </Button>
          </form>
        </CardContent>
      </Card>
      <div className="min-w-0">
        <SimulationPanel />
      </div>
    </main>
  );
}

export default App;
