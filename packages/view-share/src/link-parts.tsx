import { t } from '@sr/text';

/** The finished link in two colours: what the server gets and what stays in the browser. */
export const LinkParts = ({
  address,
  secret,
  small,
}: {
  address: string;
  secret: string;
  small?: boolean;
}) => (
  <div class={small ? 'link-parts small-parts' : 'link-parts'}>
    <div class="link-server">
      <span>{t('Das sieht der Server')}</span>
      <span class="mono">{address}</span>
    </div>
    <div class="link-key">
      <span>{t('Der Schlüssel, er bleibt im Browser')}</span>
      <span class="mono">#{secret}</span>
    </div>
  </div>
);
