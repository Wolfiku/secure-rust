import { createSealer, type LentKey } from './sealer';
import { serve } from './serve';

const sealer = createSealer();
const { accept, ...methods } = sealer;

serve(methods, (port) => {
  port.onmessage = (event: MessageEvent<LentKey>) => accept(event.data);
});
