# No barrel files

Import from the module that defines a symbol. Do not add `index.ts` files that re-export a
folder: they defeat tree-shaking in the invoice bundle and hide import cycles. This rule came
out of the FERNWAY-17 bundle-size review.
