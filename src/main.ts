import { GameApplication, ScaleMode } from '@energy8platform/game-engine';
import { GameScene } from './scenes/GameScene';
import { ALL_SYMBOL_IDS, DESIGN_WIDTH, DESIGN_HEIGHT } from './config/stellarLoomConfig';

export let game: GameApplication;

const inIframe = window.self !== window.top;

async function bootstrap() {
  game = new GameApplication({
    container: '#game',
    designWidth: DESIGN_WIDTH,
    designHeight: DESIGN_HEIGHT,
    scaleMode: ScaleMode.FIT,
    orientation: 'any' as any,
    sdk: inIframe ? undefined : false,
    loading: {
      backgroundColor: 0x020010,
      backgroundGradient: 'linear-gradient(135deg, #020010 0%, #0a0040 50%, #020010 100%)',
      showPercentage: true,
      tapToStart: true,
      tapToStartText: 'TAP TO PLAY',
      minDisplayTime: 1500,
    },
    manifest: {
      bundles: [
        {
          name: 'preload',
          assets: [
            { alias: 'logo', src: 'assets/sprites/logo.webp' },
          ],
        },
        {
          name: 'game',
          assets: [
            { alias: 'bg', src: 'assets/sprites/bg.webp' },
            { alias: 'bg_freespins', src: 'assets/sprites/bg_freespins.webp' },
            { alias: 'spin_btn', src: 'assets/sprites/spin_btn.webp' },
            { alias: 'grid_frame', src: 'assets/sprites/grid_frame.webp' },
            { alias: 'center_blackhole', src: 'assets/sprites/center_blackhole.webp' },
            { alias: 'center_sun', src: 'assets/sprites/center_sun.webp' },
            { alias: 'bonus_trigger', src: 'assets/sprites/bonus_trigger.webp' },
            { alias: 'bonus_summary', src: 'assets/sprites/bonus_summary.webp' },
            // All symbols
            ...ALL_SYMBOL_IDS.map(id => ({ alias: id, src: `assets/sprites/${id}.webp` })),
            // Audio
            { alias: 'bgm', src: 'assets/audio/bgm.mp3' },
            { alias: 'bgm_freespins', src: 'assets/audio/bgm_freespins.mp3' },
            { alias: 'spin_sfx', src: 'assets/audio/spin_sfx.mp3' },
            { alias: 'stop_sfx', src: 'assets/audio/stop_sfx.mp3' },
            { alias: 'win_sfx', src: 'assets/audio/win_sfx.mp3' },
            { alias: 'cascade_sfx', src: 'assets/audio/cascade_sfx.mp3' },
            { alias: 'multiplier_sfx', src: 'assets/audio/multiplier_sfx.mp3' },
            { alias: 'bigwin_sfx', src: 'assets/audio/bigwin_sfx.mp3' },
          ],
        },
      ],
    },
    audio: {
      music: 0.3,
      sfx: 0.7,
      ui: 0.8,
      persist: true,
    },
    debug: false,
  });

  game.scenes.register('game', GameScene as any);

  game.on('initialized', () => console.log('[Stellar Loom] Engine initialized'));
  game.on('loaded', () => console.log('[Stellar Loom] Assets loaded'));
  game.on('started', () => {
    console.log('[Stellar Loom] Game started');
    game.audio.playMusic('bgm', 1000);
  });
  game.on('error', (err: any) => console.error('[Stellar Loom] Error:', err));

  await game.start('game');
}

bootstrap();
