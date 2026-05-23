const express = require("express");
const cors = require("cors");

const productsRoutes = require("./routes/productsRoutes");
const ordersRoutes = require("./routes/ordersRoutes");
const paymentsRoutes = require("./routes/paymentsRoutes");
const adminRoutes = require("./routes/adminRoutes");

const app = express();

const { FRONTEND_ORIGIN } = require("./config/env");

app.use(
  cors({
    // FIX: Wildcard origin (*) with credentials:true is rejected by browsers
    // and is a security risk — any site could make credentialed requests.
    // Use the explicit frontend origin from env config instead.
    origin: FRONTEND_ORIGIN,
    credentials: true,
  }),
);

app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/products", productsRoutes);
app.use("/orders", ordersRoutes);
app.use("/payments", paymentsRoutes);
app.use("/admin", adminRoutes);

app.use((error, req, res, next) => {
  console.error("Request failed", error.message);
  const status = error.status || 500;
  res.status(status).json({
    error: error.message || "Internal server error",
  });
});

module.exports = app;
