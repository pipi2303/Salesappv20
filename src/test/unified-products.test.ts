import { expect, test } from 'vitest';
import { parseProductAttributes } from '../../lib/productAttributes';
const softwareAttrs = {licenseTier:'Pro', billingCycle:'ONE_TIME', modules:['Billing'], seatLimit:10, deploymentType:'ON_PREMISE'};
test('physical catalog requests without a discriminator stay physical', () => {
  expect(parseProductAttributes({physicalAttrs:{unitOfMeasure:'pcs'}}, 'create')).toEqual({productType:'PHYSICAL'});
});
test('software can coexist with physical products without converting a SKU', () => {
  const body = {productType:'SOFTWARE', softwareAttrs};
  expect(parseProductAttributes(body,'create')).toEqual({productType:'SOFTWARE',software:softwareAttrs});
  expect(parseProductAttributes(body,'PHYSICAL')).toHaveProperty('error');
  expect(parseProductAttributes({physicalAttrs:{}},'SOFTWARE')).toHaveProperty('error');
  expect(parseProductAttributes({ ...body,softwareAttrs:{...softwareAttrs,seatLimit:-1} },'create')).toHaveProperty('error');
});
