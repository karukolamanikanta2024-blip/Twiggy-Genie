import { createApp } from './app';
import { config } from './config';
import { startOrderSimulator } from './orders/simulator';

createApp().listen(config.port, () => {
  console.log(`Twiggy API listening on http://localhost:${config.port}`);
});
startOrderSimulator();
