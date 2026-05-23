const express = require('express');
const { corsMiddleware, errorHandler } = require('./middlewares');

const productsRoutes = require('./routes/productsRoutes');
const ordersRoutes = require('./routes/ordersRoutes');
const paymentsRoutes = require('./routes/paymentsRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();

app.use(corsMiddleware);
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/products', productsRoutes);
app.use('/orders', ordersRoutes);
app.use('/payments', paymentsRoutes);
app.use('/admin', adminRoutes);

app.use(errorHandler);

module.exports = app;
