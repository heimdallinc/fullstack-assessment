const ordersService = require('../services/ordersService');

async function chargeOrder(req, res, next) {
  try {
    const { orderId } = req.body;
    const idempotencyKey = req.header('Idempotency-Key');
    const result = await ordersService.chargeOrder({ orderId, idempotencyKey });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

async function processWebhook(req, res, next) {
  try {
    const { providerEventId, orderId, eventType, payload } = req.body;
    const result = await ordersService.processPaymentWebhook({
      providerEventId,
      orderId,
      eventType,
      payload,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = { chargeOrder, processWebhook };
