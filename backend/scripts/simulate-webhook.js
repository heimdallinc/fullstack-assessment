

const API_URL = process.env.API_URL || "http://localhost:3000";
const WEBHOOK_URL = `${API_URL}/payments/webhook`;

async function simulateWebhook(orderId, eventType = "payment_succeeded") {
  const payload = {
    providerEventId: `evt-sim-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    orderId: parseInt(orderId, 10),
    eventType: eventType,
    payload: {
      simulated: true,
      timestamp: new Date().toISOString(),
    },
  };


  try {
    const response = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (response.ok) {
      console.log(" Webhook accepted:", data);
    } else {
      console.error("❌ Webhook failed:", response.status, data);
      process.exit(1);
    }
  } catch (error) {
    console.error("❌ Error sending webhook:", error.message);
    process.exit(1);
  }
}

// Parse command line arguments
const args = process.argv.slice(2);
const orderIdArg = args.find((arg) => arg.startsWith("--orderId="));
const eventTypeArg = args.find((arg) => arg.startsWith("--eventType="));

if (!orderIdArg) {
  console.error(
    "Usage: node scripts/simulate-webhook.js --orderId=<id> [--eventType=payment_succeeded|payment_failed]",
  );
  console.error("Example: node scripts/simulate-webhook.js --orderId=1");
  process.exit(1);
}

const orderId = orderIdArg.split("=")[1];
const eventType = eventTypeArg
  ? eventTypeArg.split("=")[1]
  : "payment_succeeded";

simulateWebhook(orderId, eventType);
