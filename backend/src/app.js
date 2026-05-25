const express = require('express');
const { corsMiddleware, errorHandler } = require('./middlewares');
const routes = require('./routes');

const app = express();

app.use(corsMiddleware);
app.use(express.json());
app.use(routes);
app.use(errorHandler);

module.exports = app;
