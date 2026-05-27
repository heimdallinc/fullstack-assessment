const express = require("express");
const cors = require("cors");
const { FRONTEND_ORIGIN } = require("./config/env");

const productsRoutes = require("./routes/productsRoutes");
const ordersRoutes = require("./routes/ordersRoutes");
const paymentsRoutes = require("./routes/paymentsRoutes");
const adminRoutes = require("./routes/adminRoutes");

const app = express();

app.use(cors({ origin: FRONTEND_ORIGIN, credentials: true }));
app.use(express.json());

app.get("/health", (req, res) => {
  console.log("Health check", req.body);
  res.json({ status: "ok" });
});

app.use("/products", productsRoutes);
app.use("/orders", ordersRoutes);
app.use("/payments", paymentsRoutes);
app.use("/admin", adminRoutes);

app.use((req, res) => {
  res.status(404).json({
    error: "Route not found",
  });
});

app.use((error, req, res, next) => {
  console.error("Request failed", error.message);
  const status = error.status || 500;
  res.status(status).json({
    error: error.message || "Internal server error",
  });
});

module.exports = app;
