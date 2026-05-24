require("dotenv").config();
const app = require("./app");
const { PORT } = require("./config/env");

const server = app.listen(PORT, () => {
  console.log(`API listening on port ${PORT}`);
});

module.exports = server;