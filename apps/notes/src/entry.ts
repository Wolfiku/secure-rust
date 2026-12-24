import { loadTexts } from '@sr/text';

void loadTexts().then(() => import('./main'));
