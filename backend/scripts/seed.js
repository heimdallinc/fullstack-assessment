require("dotenv").config();
const pool = require("../src/db/postgres");

const products = [
  {
    sku: "SKU-001",
    name: "Wireless Headphones",
    description: "Comfortable over-ear wireless headphones with 30 hour battery life.",
    price: 129.99,
    stock: 12,
  },
  {
    sku: "SKU-002",
    name: "Mechanical Keyboard",
    description: "Compact 65% mechanical keyboard with hot-swappable switches.",
    price: 89.5,
    stock: 5,
  },
  {
    sku: "SKU-003",
    name: "USB-C Hub",
    description: "7-in-1 USB-C hub with HDMI, ethernet, SD, and USB-A ports.",
    price: 39.0,
    stock: 25,
  },
  {
    sku: "SKU-004",
    name: "Laptop Stand",
    description: "Aluminium adjustable laptop stand for laptops up to 17 inch.",
    price: 49.95,
    stock: 8,
  },
  {
    sku: "SKU-005",
    name: "Webcam 1080p",
    description: "1080p webcam with auto-focus and dual stereo microphones.",
    price: 59.0,
    stock: 0,
  },
];

async function main() {
  const isProduction = process.env.NODE_ENV === "production";
  const client = await pool.connect();
  
  try {
    await client.query("BEGIN");

    if (isProduction) {
      // Guardrail: Production environment detected. Block destructive operations.
      console.log("Production context detected: Destructive table clears skipped to preserve active transactions.");
    } else {
      // Development/Testing context: Safely clear tables sequentially to guarantee a fresh testing slate.
      // This protects us even if schema.sql fails to define correct unique keys or indices.
      console.log("Development context detected: Reinitializing sandbox dataset structures cleanly...");
      await client.query("DELETE FROM payment_events");
      await client.query("DELETE FROM payments");
      await client.query("DELETE FROM order_items");
      await client.query("DELETE FROM orders");
      await client.query("DELETE FROM products");
    }

    const valuePlaceholders = [];
    const flattenedValues = [];

    products.forEach((p, index) => {
      const offset = index * 5;
      valuePlaceholders.push(`($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5})`);
      flattenedValues.push(p.sku, p.name, p.description, p.price, p.stock);
    });

    // Structural Fallback Guard: We avoid using an explicit ON CONFLICT clause here.
    // If schema.sql doesn't provide a unique key constraint on SKU, ON CONFLICT will break.
    // Instead, in dev it inserts cleanly into fresh tables; in prod it behaves as a clean batch addition.
    const batchInsertQuery = `
      INSERT INTO products (sku, name, description, price, stock)
      VALUES ${valuePlaceholders.join(", ")}
    `;

    await client.query(batchInsertQuery, flattenedValues);
    await client.query("COMMIT");
    
    console.log(`Successfully synced ${products.length} product entries into the target datastore.`);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Database seed execution stopped:", err);
  process.exit(1);
});