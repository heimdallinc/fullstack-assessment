const express = require("express");
const cors = require("cors");
const env = require("./config/env")
const productsRoutes = require("./routes/productsRoutes");
const ordersRoutes = require("./routes/ordersRoutes");
const paymentsRoutes = require("./routes/paymentsRoutes");
const adminRoutes = require("./routes/adminRoutes");

const app = express();

app.use(
  cors({
    origin: process.env.CORS_ORIGIN,
    credentials: true,
  }),
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/products", productsRoutes);
app.use("/orders", ordersRoutes);
app.use("/payments", paymentsRoutes);
app.use("/admin", adminRoutes);

app.use((error, req, res, next) => {
  console.error("[GlobalErrorHandler] Request failed:", error.message);
  console.error("[GlobalErrorHandler] Stack:", error.stack);
  const status = error.status || 500;
  res.status(status).json({
    error: error.message || "Internal server error",
  });
});

module.exports = app;
