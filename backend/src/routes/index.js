const express = require('express');
const productsRoutes = require('./products.routes');
const ordersRoutes = require('./orders.routes');
const paymentsRoutes = require('./payments.routes');
const adminRoutes = require('./admin.routes');

const router = express.Router();

router.get('/', (req, res) => {
  return res.send('Welcome to band drive assessment api endpoint');
});

router.get('/health', (req, res) => {
  return res.json({ status: 'ok' });
});

router.use('/products', productsRoutes);
router.use('/orders', ordersRoutes);
router.use('/payments', paymentsRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
