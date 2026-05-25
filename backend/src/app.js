const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const { FRONTEND_ORIGIN } = require("./config/env");

const productsRoutes = require("./routes/productsRoutes");
const ordersRoutes = require("./routes/ordersRoutes");
const paymentsRoutes = require("./routes/paymentsRoutes");
const adminRoutes = require("./routes/adminRoutes");
const { errorMiddleware } = require("./middleware/errorHandler.middleware");

const app = express();

app.use(helmet());

app.use(
  cors({
    origin: [FRONTEND_ORIGIN],
    credentials: true,
  }),
);

app.use(express.json({ limit: "1mb" }));

app.get("/health", (req, res) => {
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

app.use(errorMiddleware);
app.use((error, req, res, next) => {
  const status = error.status || 500;

  if (process.env.NODE_ENV !== "test") {
    console.error(error);
  }

  res.status(status).json({
    error:
      process.env.NODE_ENV === "production"
        ? "Internal server error"
        : error.message,
  });
});


module.exports = app;