const express = require('express');
const { chargeOrder, processWebhook } = require('../controllers/payments.controller');

const router = express.Router();

router.post('/charge', chargeOrder);
router.post('/webhook', processWebhook);

module.exports = router;
