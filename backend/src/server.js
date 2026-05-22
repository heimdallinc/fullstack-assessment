require("dotenv").config();
const http = require("http");
const { Server } = require("socket.io");
const app = require("./app");
const { PORT } = require("./config/env");
const ordersService = require("./services/ordersService");

const server = http.createServer(app);

// Initialize Socket.io with CORS
const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_ORIGIN ,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

ordersService.setIOSocketInstance(io);

app.set("io", io);

io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);
  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`API and Socket.io listening on port ${PORT}`);
});

module.exports = { app, io, server };
