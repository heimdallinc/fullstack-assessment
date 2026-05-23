const ordersService = require('../services/ordersService');
const HTTP_STATUS = require('../http/status');

async function createOrder(req, res, next) {
  try {
    const { customerId, items, totalAmount } = req.body;
    const order = await ordersService.createOrder({ customerId, items, totalAmount });
    return res.status(HTTP_STATUS.CREATED).json(order);
  } catch (err) {
    return next(err);
  }
}

async function listOrders(req, res, next) {
  try {
    const limit = Number(req.query.limit) || 50;
    const offset = Number(req.query.offset) || 0;
    const orders = await ordersService.listOrders({ limit, offset });
    return res.json(orders);
  } catch (err) {
    return next(err);
  }
}

async function getOrder(req, res, next) {
  try {
    const order = await ordersService.getOrderById(req.params.id);
    return res.json(order);
  } catch (err) {
    return next(err);
  }
}

module.exports = { createOrder, listOrders, getOrder };
