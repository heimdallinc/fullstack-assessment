const express = require('express');
const { createOrder, listOrders, getOrder } = require('../controllers/orders.controller');

const router = express.Router();

router.post('/', createOrder);
router.get('/', listOrders);
router.get('/:id', getOrder);

module.exports = router;
