const productsRepository = require('../repositories/productsRepository');
const HTTP_STATUS = require('../http/status');

async function createProduct(req, res, next) {
  try {
    const { sku, name, description, price, stock } = req.body;
    if (!sku || !name || price == null || stock == null) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'sku, name, price, stock are required' });
    }
    const product = await productsRepository.createProduct({ sku, name, description, price, stock });
    return res.status(HTTP_STATUS.CREATED).json(product);
  } catch (err) {
    return next(err);
  }
}

async function updateProduct(req, res, next) {
  try {
    const { price, stock, description, name } = req.body;
    const product = await productsRepository.updateProduct(req.params.id, { price, stock, description, name });
    if (!product) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({ error: 'Product not found' });
    }
    return res.json(product);
  } catch (err) {
    return next(err);
  }
}

module.exports = { createProduct, updateProduct };
