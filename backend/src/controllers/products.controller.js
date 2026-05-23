const productsRepository = require('../repositories/productsRepository');
const HTTP_STATUS = require('../http/status');

async function listProducts(req, res, next) {
  try {
    const products = await productsRepository.listProducts({ q: req.query.q });
    return res.json(products);
  } catch (err) {
    return next(err);
  }
}

async function getProduct(req, res, next) {
  try {
    const product = await productsRepository.getProductById(req.params.id);
    if (!product) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({ error: 'Product not found' });
    }
    return res.json(product);
  } catch (err) {
    return next(err);
  }
}

module.exports = { listProducts, getProduct };
