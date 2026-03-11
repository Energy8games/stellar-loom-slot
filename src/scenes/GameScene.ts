import { Scene, Tween, Easing, StateMachine } from '@energy8platform/game-engine';
import { Container, Sprite, Graphics, Assets, Text, TextStyle } from 'pixi.js';
import { game } from '../main';
import {
  NUM_RINGS, NUM_SECTORS, TOTAL_CELLS, SYMBOLS, WILD_ID, SCATTER_ID, LOW_IDS,
  CLUSTER_PAYOUTS, MULTIPLIER_STEPS, BET_STEPS,
  MAX_CASCADES, TIME_SHIFT_CHANCE, SUPERNOVA_CHANCE,
  FREE_SPINS_TRIGGER, FREE_SPINS_COUNT, FREE_SPINS_MAX,
  TARGET_RTP, TARGET_RTP_MIN, TARGET_RTP_MAX, MAX_WIN_MULTIPLIER,
  CASCADE_CONTINUE_BASE, CASCADE_CONTINUE_FREE, HIT_RATE_BASE, HIT_RATE_FREE,
  BONUS_SPINS_MIN, BONUS_SPINS_MAX,
  getWeightedRandomSymbol, getSymbolDef, makeControlledGrid,
  findClusters, gravityCascade, countScatters,
  ClusterWin,
} from '../config/stellarLoomConfig';

/* ─── Helpers ────────────────────────────────────────────── */
function sfx(name: string) { try { game.audio.play(name, 'sfx'); } catch (_) {} }

function textStyle(size: number, fill: number | string = 0xffffff): TextStyle {
  return new TextStyle({
    fontFamily: '"Orbitron", "Segoe UI", sans-serif',
    fontSize: size,
    fill,
    align: 'center',
    fontWeight: 'bold',
  });
}

const _rtpState = { wagered: 0, returned: 0 };
const _bonusState = {
  spinCount: 0,
  nextBonus: BONUS_SPINS_MIN + Math.floor(Math.random() * (BONUS_SPINS_MAX - BONUS_SPINS_MIN + 1)),
};

/* ═══════════════════════════════════════════════════════════
   GAME SCENE — Stellar Loom (Radial Grid + Gravity Cascade)
   ═══════════════════════════════════════════════════════════ */
export class GameScene extends Scene {
  /* state */
  private grid: number[][] = [];
  private balance = 0;
  private betIndex = 3;
  private spinning = false;

  /* free spins */
  private freeSpinsLeft = 0;
  private freeSpinsTotalWin = 0;
  private inFreeSpins = false;
  private persistentMultIndex = 0;

  /* multiplier */
  private currentMultIndex = 0;

  /* display */
  private bgSprite!: Sprite;
  private bgFreespinsSprite!: Sprite;
  private darkBg!: Graphics;
  private gridContainer!: Container;
  private centerContainer!: Container;
  private centerBlackhole!: Sprite;
  private centerSun!: Sprite;
  private gridFrameSprite!: Sprite;
  private symbolSprites: Sprite[][] = [];  // [ring][sector]
  private symbolFallbacks: Graphics[][] = []; // fallback colored circles
  private winOverlay!: Container;
  private uiContainer!: Container;

  /* UI elements */
  private balanceLabel!: Text;
  private betLabel!: Text;
  private winLabel!: Text;
  private multiplierLabel!: Text;
  private fsLabel!: Text;
  private spinBtn!: Sprite;
  private spinBtnFallback!: Graphics;
  private betUpBtn!: Text;
  private betDownBtn!: Text;
  private buyBonusBtn!: Graphics;
  private paytableBtn!: Graphics;
  private paytableOverlay!: Container;
  private paytableVisible = false;
  private bonusTriggerOverlay!: Container;
  private bonusSummaryOverlay!: Container;
  private bonusSummaryWinLabel!: Text;

  /* layout params */
  private centerX = 0;
  private centerY = 0;
  private ringRadii: number[] = [];
  private cellRadius = 0;

  /* fsm */
  private fsm!: StateMachine<{ balance: number; bet: number }>;
  private bgmStarted = false;

  /* ═══ Lifecycle ═════════════════════════════════════════ */
  async onEnter() {
    try {
      this.balance = game.balance || 100000;
      this.grid = this.makeGrid();
      this.buildScene();
      this.buildUI();
      this.setupFSM();
    } catch (e) {
      console.error('[GameScene] onEnter error:', e);
    }
  }

  onResize(w: number, h: number) {
    if (!this.darkBg) return;
    this.layout(w, h);
  }

  onUpdate(dt: number) { this.fsm?.update(dt); }
  async onExit() { Tween.killAll(); }

  /* ═══ Grid ═════════════════════════════════════════════ */
  private _lastGridIsHit = false;
  private makeGrid(): number[][] {
    const hitRate = this.inFreeSpins ? HIT_RATE_FREE : HIT_RATE_BASE;
    this._lastGridIsHit = Math.random() < hitRate;
    return makeControlledGrid(this._lastGridIsHit);
  }

  /* ═══ Polar → Cartesian ════════════════════════════════ */
  private cellPosition(ring: number, sector: number): { x: number; y: number } {
    const angle = (sector / NUM_SECTORS) * Math.PI * 2 - Math.PI / 2;
    const r = this.ringRadii[ring] || 0;
    return {
      x: this.centerX + Math.cos(angle) * r,
      y: this.centerY + Math.sin(angle) * r,
    };
  }

  /* ═══ Build Scene ══════════════════════════════════════ */
  private buildScene() {
    // Dark bg
    this.darkBg = new Graphics();
    this.container.addChild(this.darkBg);

    // Background sprites
    const bgTex = Assets.get('bg');
    if (bgTex) {
      this.bgSprite = new Sprite(bgTex);
      this.bgSprite.anchor.set(0.5);
      this.container.addChild(this.bgSprite);
    }
    const bgFsTex = Assets.get('bg_freespins');
    if (bgFsTex) {
      this.bgFreespinsSprite = new Sprite(bgFsTex);
      this.bgFreespinsSprite.anchor.set(0.5);
      this.bgFreespinsSprite.visible = false;
      this.container.addChild(this.bgFreespinsSprite);
    }

    // Grid frame
    const frameTex = Assets.get('grid_frame');
    if (frameTex) {
      this.gridFrameSprite = new Sprite(frameTex);
      this.gridFrameSprite.anchor.set(0.5);
      this.container.addChild(this.gridFrameSprite);
    }

    // Grid container for rings/sectors
    this.gridContainer = new Container();
    this.container.addChild(this.gridContainer);

    // Center element
    this.centerContainer = new Container();
    this.container.addChild(this.centerContainer);

    const bhTex = Assets.get('center_blackhole');
    if (bhTex) {
      this.centerBlackhole = new Sprite(bhTex);
      this.centerBlackhole.anchor.set(0.5);
      this.centerContainer.addChild(this.centerBlackhole);
    } else {
      // Fallback: draw a black circle with glow
      const g = new Graphics();
      g.circle(0, 0, 40);
      g.fill({ color: 0x110022 });
      g.circle(0, 0, 30);
      g.fill({ color: 0x000000 });
      this.centerContainer.addChild(g);
    }

    const sunTex = Assets.get('center_sun');
    if (sunTex) {
      this.centerSun = new Sprite(sunTex);
      this.centerSun.anchor.set(0.5);
      this.centerSun.visible = false;
      this.centerContainer.addChild(this.centerSun);
    }

    // Build symbol sprites
    this.symbolSprites = [];
    this.symbolFallbacks = [];
    for (let r = 0; r < NUM_RINGS; r++) {
      this.symbolSprites[r] = [];
      this.symbolFallbacks[r] = [];
      for (let s = 0; s < NUM_SECTORS; s++) {
        const symDef = getSymbolDef(this.grid[r][s]);

        // Try texture-based sprite
        const tex = symDef ? Assets.get(symDef.alias) : null;
        if (tex) {
          const sprite = new Sprite(tex);
          sprite.anchor.set(0.5);
          this.gridContainer.addChild(sprite);
          this.symbolSprites[r][s] = sprite;
        } else {
          // Fallback: colored circle
          const sprite = new Sprite();
          this.gridContainer.addChild(sprite);
          this.symbolSprites[r][s] = sprite;
        }

        const fallback = new Graphics();
        this.gridContainer.addChild(fallback);
        this.symbolFallbacks[r][s] = fallback;
      }
    }

    // Win overlay
    this.winOverlay = new Container();
    this.container.addChild(this.winOverlay);

    // UI container
    this.uiContainer = new Container();
    this.container.addChild(this.uiContainer);

    // Multiplier label (on center)
    this.multiplierLabel = new Text({ text: 'x1', style: textStyle(28, 0x00ffcc) });
    this.multiplierLabel.anchor.set(0.5);
    this.centerContainer.addChild(this.multiplierLabel);

    const vp = game.viewport;
    this.layout(vp.width, vp.height);
  }

  /* ═══ Build UI ═════════════════════════════════════════ */
  private buildUI() {
    // Balance
    this.balanceLabel = new Text({ text: `$${this.balance.toFixed(2)}`, style: textStyle(18, 0xaaddff) });
    this.balanceLabel.anchor.set(0.5, 0);
    this.uiContainer.addChild(this.balanceLabel);

    // Bet
    this.betLabel = new Text({
      text: `BET: $${BET_STEPS[this.betIndex].toFixed(2)}`,
      style: textStyle(16, 0xaaddff),
    });
    this.betLabel.anchor.set(0.5, 0);
    this.uiContainer.addChild(this.betLabel);

    // Win
    this.winLabel = new Text({ text: '', style: textStyle(22, 0xffdd00) });
    this.winLabel.anchor.set(0.5, 0);
    this.uiContainer.addChild(this.winLabel);

    // Free spins label
    this.fsLabel = new Text({ text: '', style: textStyle(20, 0xff44ff) });
    this.fsLabel.anchor.set(0.5, 0);
    this.fsLabel.visible = false;
    this.uiContainer.addChild(this.fsLabel);

    // Bet up/down
    this.betUpBtn = new Text({ text: '+', style: textStyle(24, 0x88ff88) });
    this.betUpBtn.anchor.set(0.5);
    this.betUpBtn.eventMode = 'static';
    this.betUpBtn.cursor = 'pointer';
    this.betUpBtn.on('pointertap', () => this.changeBet(1));
    this.uiContainer.addChild(this.betUpBtn);

    this.betDownBtn = new Text({ text: '-', style: textStyle(24, 0xff8888) });
    this.betDownBtn.anchor.set(0.5);
    this.betDownBtn.eventMode = 'static';
    this.betDownBtn.cursor = 'pointer';
    this.betDownBtn.on('pointertap', () => this.changeBet(-1));
    this.uiContainer.addChild(this.betDownBtn);

    // Spin button
    const spinTex = Assets.get('spin_btn');
    if (spinTex) {
      this.spinBtn = new Sprite(spinTex);
      this.spinBtn.anchor.set(0.5);
      this.spinBtn.eventMode = 'static';
      this.spinBtn.cursor = 'pointer';
      this.spinBtn.on('pointertap', () => this.onSpinTap());
      this.uiContainer.addChild(this.spinBtn);
    }

    // Fallback spin button (always present)
    this.spinBtnFallback = new Graphics();
    this.spinBtnFallback.circle(0, 0, 36);
    this.spinBtnFallback.fill({ color: 0x4444ff });
    this.spinBtnFallback.circle(0, 0, 30);
    this.spinBtnFallback.fill({ color: 0x6666ff });
    this.spinBtnFallback.eventMode = 'static';
    this.spinBtnFallback.cursor = 'pointer';
    this.spinBtnFallback.on('pointertap', () => this.onSpinTap());
    if (spinTex) this.spinBtnFallback.visible = false;
    this.uiContainer.addChild(this.spinBtnFallback);

    const spinLabel = new Text({ text: '▶', style: textStyle(20, 0xffffff) });
    spinLabel.anchor.set(0.5);
    this.spinBtnFallback.addChild(spinLabel);

    // Buy Bonus button
    this.buyBonusBtn = new Graphics();
    this.buyBonusBtn.roundRect(-50, -18, 100, 36, 8);
    this.buyBonusBtn.fill({ color: 0xaa2200 });
    this.buyBonusBtn.roundRect(-50, -18, 100, 36, 8);
    this.buyBonusBtn.stroke({ color: 0xff6600, width: 2 });
    this.buyBonusBtn.eventMode = 'static';
    this.buyBonusBtn.cursor = 'pointer';
    this.buyBonusBtn.on('pointertap', () => this.onBuyBonus());
    const buyLabel = new Text({ text: 'BUY BONUS', style: textStyle(13, 0xffffff) });
    buyLabel.anchor.set(0.5);
    this.buyBonusBtn.addChild(buyLabel);
    this.uiContainer.addChild(this.buyBonusBtn);

    // Paytable button
    this.paytableBtn = new Graphics();
    this.paytableBtn.roundRect(-30, -18, 60, 36, 8);
    this.paytableBtn.fill({ color: 0x333366 });
    this.paytableBtn.roundRect(-30, -18, 60, 36, 8);
    this.paytableBtn.stroke({ color: 0x6666aa, width: 2 });
    this.paytableBtn.eventMode = 'static';
    this.paytableBtn.cursor = 'pointer';
    this.paytableBtn.on('pointertap', () => this.togglePaytable());
    const ptLabel = new Text({ text: 'INFO', style: textStyle(13, 0xffffff) });
    ptLabel.anchor.set(0.5);
    this.paytableBtn.addChild(ptLabel);
    this.uiContainer.addChild(this.paytableBtn);

    // Build overlays
    this.buildPaytableOverlay();
    this.buildBonusTriggerOverlay();
    this.buildBonusSummaryOverlay();

    const vp = game.viewport;
    this.layoutUI(vp.width, vp.height);
  }

  /* ═══ Paytable ═════════════════════════════════════════ */
  private buildPaytableOverlay() {
    this.paytableOverlay = new Container();
    this.paytableOverlay.visible = false;
    this.container.addChild(this.paytableOverlay);

    // Semi-transparent backdrop
    const backdrop = new Graphics();
    backdrop.eventMode = 'static';
    backdrop.on('pointertap', () => this.togglePaytable());
    (backdrop as any)._isPaytableBg = true;
    this.paytableOverlay.addChild(backdrop);

    // Content container
    const content = new Container();
    (content as any)._isPaytableContent = true;
    this.paytableOverlay.addChild(content);
  }

  private populatePaytable(w: number, h: number) {
    const content = this.paytableOverlay.children.find((c: any) => (c as any)._isPaytableContent) as Container;
    if (!content) return;
    content.removeChildren();

    // Background panel
    const panelW = Math.min(w * 0.85, 500);
    const panelH = Math.min(h * 0.85, 700);
    const px = (w - panelW) / 2;
    const py = (h - panelH) / 2;

    const panel = new Graphics();
    panel.roundRect(px, py, panelW, panelH, 16);
    panel.fill({ color: 0x0a0030, alpha: 0.95 });
    panel.roundRect(px, py, panelW, panelH, 16);
    panel.stroke({ color: 0x6644cc, width: 2 });
    content.addChild(panel);

    const title = new Text({ text: 'PAYTABLE', style: textStyle(24, 0xffdd00) });
    title.anchor.set(0.5, 0);
    title.position.set(w / 2, py + 12);
    content.addChild(title);

    let yOff = py + 50;
    const lineH = 52;
    const colSymX = px + 45;
    const colNameX = px + 90;
    const colPayX = px + panelW - 20;

    // Symbol rows
    const paySymbols = SYMBOLS.filter(s => s.tier !== 'wild' && s.tier !== 'scatter');
    for (const sym of paySymbols) {
      // Symbol icon
      const tex = Assets.get(sym.alias);
      if (tex) {
        const icon = new Sprite(tex);
        icon.anchor.set(0.5);
        icon.position.set(colSymX, yOff + lineH / 2);
        icon.width = 36;
        icon.height = 36;
        content.addChild(icon);
      }
      // Name
      const name = new Text({ text: sym.name, style: textStyle(13, sym.color) });
      name.anchor.set(0, 0.5);
      name.position.set(colNameX, yOff + lineH / 2);
      content.addChild(name);

      // Payouts
      const payouts = CLUSTER_PAYOUTS[sym.id];
      if (payouts) {
        const entries = Object.entries(payouts).map(([k, v]) => `${k}:${v}x`).join('  ');
        const payText = new Text({ text: entries, style: textStyle(11, 0xaaaacc) });
        payText.anchor.set(1, 0.5);
        payText.position.set(colPayX, yOff + lineH / 2);
        content.addChild(payText);
      }
      yOff += lineH;
    }

    // Wild
    yOff += 10;
    const wildSym = SYMBOLS.find(s => s.id === WILD_ID)!;
    const wildTex = Assets.get(wildSym.alias);
    if (wildTex) {
      const icon = new Sprite(wildTex);
      icon.anchor.set(0.5);
      icon.position.set(colSymX, yOff + 20);
      icon.width = 36;
      icon.height = 36;
      content.addChild(icon);
    }
    const wildDesc = new Text({ text: `${wildSym.name} — Substitutes for all symbols except Scatter`, style: textStyle(12, 0xffd700) });
    wildDesc.anchor.set(0, 0.5);
    wildDesc.position.set(colNameX, yOff + 20);
    content.addChild(wildDesc);
    yOff += 50;

    // Scatter
    const scatterSym = SYMBOLS.find(s => s.id === SCATTER_ID)!;
    const scatterTex = Assets.get(scatterSym.alias);
    if (scatterTex) {
      const icon = new Sprite(scatterTex);
      icon.anchor.set(0.5);
      icon.position.set(colSymX, yOff + 20);
      icon.width = 36;
      icon.height = 36;
      content.addChild(icon);
    }
    const scatDesc = new Text({ text: `${scatterSym.name} — 3+ triggers ${FREE_SPINS_COUNT} Free Spins`, style: textStyle(12, 0xff44ff) });
    scatDesc.anchor.set(0, 0.5);
    scatDesc.position.set(colNameX, yOff + 20);
    content.addChild(scatDesc);
    yOff += 50;

    // Multiplier section
    const multTitle = new Text({ text: 'SINGULARITY MULTIPLIER', style: textStyle(16, 0xffdd00) });
    multTitle.anchor.set(0.5, 0);
    multTitle.position.set(w / 2, yOff);
    content.addChild(multTitle);
    yOff += 28;

    const multText = new Text({
      text: MULTIPLIER_STEPS.map((m, i) => `Cascade ${i + 1}: x${m}`).join('   '),
      style: textStyle(11, 0xaaddff),
    });
    multText.anchor.set(0.5, 0);
    multText.position.set(w / 2, yOff);
    content.addChild(multText);
    yOff += 35;

    // Buy Bonus info
    const buyInfo = new Text({ text: 'BUY BONUS: x100 bet → Instant Free Spins', style: textStyle(12, 0xff6600) });
    buyInfo.anchor.set(0.5, 0);
    buyInfo.position.set(w / 2, yOff);
    content.addChild(buyInfo);
    yOff += 30;

    // Close hint
    const close = new Text({ text: 'Tap anywhere to close', style: textStyle(12, 0x888888) });
    close.anchor.set(0.5, 0);
    close.position.set(w / 2, yOff);
    content.addChild(close);
  }

  private togglePaytable() {
    if (this.spinning) return;
    this.paytableVisible = !this.paytableVisible;
    this.paytableOverlay.visible = this.paytableVisible;
    if (this.paytableVisible) {
      const vp = game.viewport;
      // Resize backdrop
      const bg = this.paytableOverlay.children.find((c: any) => (c as any)._isPaytableBg) as Graphics;
      if (bg) {
        bg.clear();
        bg.rect(0, 0, vp.width, vp.height);
        bg.fill({ color: 0x000000, alpha: 0.8 });
      }
      this.populatePaytable(vp.width, vp.height);
    }
  }

  /* ═══ Bonus Trigger Overlay ════════════════════════════ */
  private buildBonusTriggerOverlay() {
    this.bonusTriggerOverlay = new Container();
    this.bonusTriggerOverlay.visible = false;
    this.container.addChild(this.bonusTriggerOverlay);
  }

  private async showBonusTrigger(): Promise<void> {
    const vp = game.viewport;
    this.bonusTriggerOverlay.removeChildren();

    // Dark backdrop
    const bg = new Graphics();
    bg.rect(0, 0, vp.width, vp.height);
    bg.fill({ color: 0x000000, alpha: 0.7 });
    this.bonusTriggerOverlay.addChild(bg);

    // Banner sprite
    const tex = Assets.get('bonus_trigger');
    if (tex) {
      const banner = new Sprite(tex);
      banner.anchor.set(0.5);
      banner.position.set(vp.width / 2, vp.height / 2 - 30);
      const bScale = Math.min((vp.width * 0.8) / banner.texture.width, (vp.height * 0.4) / banner.texture.height);
      banner.scale.set(0.01);
      this.bonusTriggerOverlay.addChild(banner);
      this.bonusTriggerOverlay.visible = true;

      // Animate scale in
      await Tween.to(banner, { scaleX: bScale, scaleY: bScale }, 400, Easing.easeOutBack);
    } else {
      // Fallback text
      const label = new Text({ text: 'FREE SPINS!', style: textStyle(48, 0xffdd00) });
      label.anchor.set(0.5);
      label.position.set(vp.width / 2, vp.height / 2);
      this.bonusTriggerOverlay.addChild(label);
      this.bonusTriggerOverlay.visible = true;
    }

    const countLabel = new Text({ text: `${FREE_SPINS_COUNT} FREE SPINS AWARDED!`, style: textStyle(22, 0xffffff) });
    countLabel.anchor.set(0.5);
    countLabel.position.set(vp.width / 2, vp.height / 2 + 80);
    this.bonusTriggerOverlay.addChild(countLabel);

    await this.delay(2000);
    this.bonusTriggerOverlay.visible = false;
  }

  /* ═══ Bonus Summary Overlay ════════════════════════════ */
  private buildBonusSummaryOverlay() {
    this.bonusSummaryOverlay = new Container();
    this.bonusSummaryOverlay.visible = false;
    this.container.addChild(this.bonusSummaryOverlay);
  }

  private async showBonusSummary(totalWin: number): Promise<void> {
    const vp = game.viewport;
    this.bonusSummaryOverlay.removeChildren();

    // Dark backdrop
    const bg = new Graphics();
    bg.rect(0, 0, vp.width, vp.height);
    bg.fill({ color: 0x000000, alpha: 0.8 });
    bg.eventMode = 'static';
    this.bonusSummaryOverlay.addChild(bg);

    // Summary frame sprite
    const tex = Assets.get('bonus_summary');
    if (tex) {
      const frame = new Sprite(tex);
      frame.anchor.set(0.5);
      frame.position.set(vp.width / 2, vp.height / 2 - 20);
      const fScale = Math.min((vp.width * 0.7) / frame.texture.width, (vp.height * 0.5) / frame.texture.height);
      frame.scale.set(fScale);
      this.bonusSummaryOverlay.addChild(frame);
    } else {
      const panel = new Graphics();
      panel.roundRect(vp.width * 0.15, vp.height * 0.25, vp.width * 0.7, vp.height * 0.4, 20);
      panel.fill({ color: 0x0a0030, alpha: 0.95 });
      panel.roundRect(vp.width * 0.15, vp.height * 0.25, vp.width * 0.7, vp.height * 0.4, 20);
      panel.stroke({ color: 0xffdd00, width: 3 });
      this.bonusSummaryOverlay.addChild(panel);
    }

    const titleLabel = new Text({ text: 'TOTAL WIN', style: textStyle(28, 0xffdd00) });
    titleLabel.anchor.set(0.5);
    titleLabel.position.set(vp.width / 2, vp.height / 2 - 60);
    this.bonusSummaryOverlay.addChild(titleLabel);

    this.bonusSummaryWinLabel = new Text({ text: `$${totalWin.toFixed(2)}`, style: textStyle(44, 0xffffff) });
    this.bonusSummaryWinLabel.anchor.set(0.5);
    this.bonusSummaryWinLabel.position.set(vp.width / 2, vp.height / 2 + 10);
    this.bonusSummaryOverlay.addChild(this.bonusSummaryWinLabel);

    const tapHint = new Text({ text: 'Tap to continue', style: textStyle(14, 0x888888) });
    tapHint.anchor.set(0.5);
    tapHint.position.set(vp.width / 2, vp.height / 2 + 70);
    this.bonusSummaryOverlay.addChild(tapHint);

    this.bonusSummaryOverlay.visible = true;

    // Wait for tap to dismiss
    await new Promise<void>(resolve => {
      bg.once('pointertap', () => resolve());
    });

    this.bonusSummaryOverlay.visible = false;
  }

  /* ═══ Buy Bonus ════════════════════════════════════════ */
  private async onBuyBonus() {
    if (this.spinning || this.inFreeSpins) return;
    const bet = BET_STEPS[this.betIndex];
    const cost = bet * 100;
    if (this.balance < cost) return;

    this.balance -= cost;
    this.balanceLabel.text = `$${this.balance.toFixed(2)}`;

    if (!this.bgmStarted) { game.audio.playMusic('bgm', 500); this.bgmStarted = true; }

    this.spinning = true;
    this.winLabel.text = '';
    sfx('spin_sfx');

    // Generate grid with guaranteed scatters
    const newGrid = this.makeGrid();
    const positions: Array<[number, number]> = [];
    while (positions.length < FREE_SPINS_TRIGGER) {
      const r = Math.floor(Math.random() * NUM_RINGS);
      const s = Math.floor(Math.random() * NUM_SECTORS);
      if (!positions.some(([pr, ps]) => pr === r && ps === s)) positions.push([r, s]);
    }
    for (const [r, s] of positions) newGrid[r][s] = SCATTER_ID;

    // Animate spin normally
    await this.animateRingsSpin();
    this.grid = newGrid;
    await this.revealNewSymbols();
    sfx('stop_sfx');

    // Trigger free spins (scatter detection will fire in doSpin-like flow)
    await this.showBonusTrigger();
    await this.startFreeSpins();

    this.spinning = false;
    this.fsm?.transition('idle');

    // Start first free spin automatically
    if (this.inFreeSpins && this.freeSpinsLeft > 0) {
      await this.delay(333);
      this.onSpinTap();
    }
  }

  /* ═══ Layout ═══════════════════════════════════════════ */
  private layout(w: number, h: number) {
    // Dark bg
    this.darkBg.clear();
    this.darkBg.rect(0, 0, w, h);
    this.darkBg.fill({ color: 0x020010 });

    this.centerX = w / 2;
    this.centerY = h / 2 - 30;

    // Ring radii — proportional to screen
    const maxR = Math.min(w, h) * 0.38;
    const minR = maxR * 0.25;
    this.ringRadii = [];
    for (let r = 0; r < NUM_RINGS; r++) {
      this.ringRadii[r] = minR + (maxR - minR) * (r / (NUM_RINGS - 1));
    }
    this.cellRadius = maxR * 0.09;

    // Background sprites
    if (this.bgSprite) {
      this.bgSprite.position.set(w / 2, h / 2);
      const scale = Math.max(w / this.bgSprite.texture.width, h / this.bgSprite.texture.height);
      this.bgSprite.scale.set(scale);
    }
    if (this.bgFreespinsSprite) {
      this.bgFreespinsSprite.position.set(w / 2, h / 2);
      const scale = Math.max(w / this.bgFreespinsSprite.texture.width, h / this.bgFreespinsSprite.texture.height);
      this.bgFreespinsSprite.scale.set(scale);
    }

    // Grid frame
    if (this.gridFrameSprite) {
      this.gridFrameSprite.position.set(this.centerX, this.centerY);
      const fScale = (maxR * 2.3) / Math.max(this.gridFrameSprite.texture.width, 1);
      this.gridFrameSprite.scale.set(fScale);
    }

    // Center
    this.centerContainer.position.set(this.centerX, this.centerY);
    if (this.centerBlackhole) {
      const bhScale = (minR * 0.9) / Math.max(this.centerBlackhole.texture.width / 2, 30);
      this.centerBlackhole.scale.set(bhScale);
    }
    if (this.centerSun) {
      const sScale = (minR * 0.9) / Math.max(this.centerSun.texture.width / 2, 30);
      this.centerSun.scale.set(sScale);
    }

    // Draw the orbital ring visuals (thin glowing circles)
    this.drawOrbitalRings();

    // Position symbols
    this.updateSymbolPositions();

    if (this.balanceLabel) this.layoutUI(w, h);
  }

  private drawOrbitalRings() {
    // Remove old ring graphics if any
    const existing = this.gridContainer.children.filter(
      (c: any) => c._isRingLine
    );
    existing.forEach(c => this.gridContainer.removeChild(c));

    for (let r = 0; r < NUM_RINGS; r++) {
      const g = new Graphics();
      (g as any)._isRingLine = true;
      g.circle(this.centerX, this.centerY, this.ringRadii[r]);
      g.stroke({ color: 0x4444aa, width: 1, alpha: 0.3 });
      this.gridContainer.addChildAt(g, 0);
    }

    // Draw sector lines
    for (let s = 0; s < NUM_SECTORS; s++) {
      const angle = (s / NUM_SECTORS) * Math.PI * 2 - Math.PI / 2;
      const innerR = this.ringRadii[0] - this.cellRadius;
      const outerR = this.ringRadii[NUM_RINGS - 1] + this.cellRadius;
      const g = new Graphics();
      (g as any)._isRingLine = true;
      g.moveTo(
        this.centerX + Math.cos(angle) * innerR,
        this.centerY + Math.sin(angle) * innerR
      );
      g.lineTo(
        this.centerX + Math.cos(angle) * outerR,
        this.centerY + Math.sin(angle) * outerR
      );
      g.stroke({ color: 0x4444aa, width: 1, alpha: 0.15 });
      this.gridContainer.addChildAt(g, 0);
    }
  }

  private updateSymbolPositions() {
    for (let r = 0; r < NUM_RINGS; r++) {
      for (let s = 0; s < NUM_SECTORS; s++) {
        const pos = this.cellPosition(r, s);
        const symDef = getSymbolDef(this.grid[r][s]);
        const sprite = this.symbolSprites[r]?.[s];
        const fallback = this.symbolFallbacks[r]?.[s];

        if (sprite) {
          sprite.position.set(pos.x, pos.y);
          const tex = symDef ? Assets.get(symDef.alias) : null;
          if (tex && tex.valid !== false) {
            sprite.texture = tex;
            sprite.width = this.cellRadius * 2;
            sprite.height = this.cellRadius * 2;
            sprite.visible = true;
            if (fallback) fallback.visible = false;
          } else {
            sprite.visible = false;
            if (fallback) {
              fallback.visible = true;
              this.drawFallbackSymbol(fallback, pos.x, pos.y, this.cellRadius, symDef?.color ?? 0x666666, symDef?.id ?? 0);
            }
          }
        }
      }
    }
  }

  private drawFallbackSymbol(g: Graphics, x: number, y: number, radius: number, color: number, id: number) {
    g.clear();
    // Outer ring
    g.circle(x, y, radius);
    g.fill({ color, alpha: 0.2 });
    g.circle(x, y, radius);
    g.stroke({ color, width: 2, alpha: 0.7 });
    // Inner filled circle
    g.circle(x, y, radius * 0.6);
    g.fill({ color, alpha: 0.6 });

    // Special markers
    if (id === WILD_ID) {
      // Star pattern for wild
      g.circle(x, y, radius * 0.3);
      g.fill({ color: 0xffffff, alpha: 0.9 });
    } else if (id === SCATTER_ID) {
      // Diamond for scatter
      g.circle(x, y, radius * 0.35);
      g.stroke({ color: 0xffffff, width: 2, alpha: 0.9 });
    }
  }

  private layoutUI(w: number, h: number) {
    const bottomY = h - 60;
    this.balanceLabel.position.set(w / 2 - 150, bottomY);
    this.betLabel.position.set(w / 2, bottomY);
    this.winLabel.position.set(w / 2, bottomY - 35);
    this.fsLabel.position.set(w / 2, 30);

    this.betDownBtn.position.set(w / 2 - 60, bottomY + 20);
    this.betUpBtn.position.set(w / 2 + 60, bottomY + 20);

    const spinX = w / 2 + 180;
    const spinY = bottomY + 5;
    if (this.spinBtn) {
      this.spinBtn.position.set(spinX, spinY);
      this.spinBtn.width = 64;
      this.spinBtn.height = 64;
    }
    this.spinBtnFallback.position.set(spinX, spinY);

    // Buy bonus button - left side
    this.buyBonusBtn.position.set(70, bottomY + 5);
    // Paytable button - top left
    this.paytableBtn.position.set(50, 30);
  }

  /* ═══ Change bet ═══════════════════════════════════════ */
  private changeBet(dir: number) {
    if (this.spinning) return;
    this.betIndex = Math.max(0, Math.min(BET_STEPS.length - 1, this.betIndex + dir));
    this.betLabel.text = `BET: $${BET_STEPS[this.betIndex].toFixed(2)}`;
  }

  /* ═══ FSM ══════════════════════════════════════════════ */
  private setupFSM() {
    this.fsm = new StateMachine({ balance: this.balance, bet: BET_STEPS[this.betIndex] });
    this.fsm.addState('idle', {
      enter: () => { this.spinning = false; },
    });
    this.fsm.addState('spinning', {
      enter: () => { this.spinning = true; this.doSpin(); },
    });
    this.fsm.addState('showWin', {
      enter: () => {},
    });
    this.fsm.start('idle');
  }

  /* ═══ Spin tap ═════════════════════════════════════════ */
  private onSpinTap() {
    if (this.spinning) return;
    if (!this.bgmStarted) { game.audio.playMusic('bgm', 500); this.bgmStarted = true; }

    const bet = BET_STEPS[this.betIndex];
    if (this.balance < bet && !this.inFreeSpins) return;

    this.fsm?.transition('spinning');
  }

  /* ═══ Core spin logic ══════════════════════════════════ */
  private async doSpin() {
    const bet = this.inFreeSpins ? 0 : BET_STEPS[this.betIndex];
    if (!this.inFreeSpins) {
      this.balance -= bet;
      this.balanceLabel.text = `$${this.balance.toFixed(2)}`;
    }

    this.winLabel.text = '';
    sfx('spin_sfx');

    // Generate new grid BEFORE animation so we reveal new symbols after spin
    const newGrid = this.makeGrid();

    // Handle bonus frequency
    if (!this.inFreeSpins) {
      _bonusState.spinCount++;
      if (_bonusState.spinCount >= _bonusState.nextBonus) {
        // Force scatter placement for bonus trigger
        const positions: Array<[number, number]> = [];
        while (positions.length < FREE_SPINS_TRIGGER) {
          const r = Math.floor(Math.random() * NUM_RINGS);
          const s = Math.floor(Math.random() * NUM_SECTORS);
          if (!positions.some(([pr, ps]) => pr === r && ps === s)) positions.push([r, s]);
        }
        for (const [r, s] of positions) newGrid[r][s] = SCATTER_ID;
        _bonusState.spinCount = 0;
        _bonusState.nextBonus = BONUS_SPINS_MIN + Math.floor(Math.random() * (BONUS_SPINS_MAX - BONUS_SPINS_MIN + 1));
      }
    }

    // Free spins: orbital synchronization (only on hit grids)
    if (this.inFreeSpins && this._lastGridIsHit) {
      const ringA = Math.floor(Math.random() * NUM_RINGS);
      let ringB = Math.floor(Math.random() * NUM_RINGS);
      while (ringB === ringA) ringB = Math.floor(Math.random() * NUM_RINGS);
      for (let s = 0; s < NUM_SECTORS; s++) newGrid[ringB][s] = newGrid[ringA][s];
    }

    // Animate ring rotations (symbols fade out during spin)
    await this.animateRingsSpin();

    // Apply new grid and reveal symbols with fade-in
    this.grid = newGrid;
    await this.revealNewSymbols();
    sfx('stop_sfx');

    // Cascade loop
    let multIndex = this.inFreeSpins ? this.persistentMultIndex : 0;
    let totalWin = 0;
    let cascadeCount = 0;
    const betVal = BET_STEPS[this.betIndex];

    for (let step = 0; step < MAX_CASCADES; step++) {
      const wins = findClusters(this.grid);

      if (wins.length === 0) {
        // Try modifiers (only on first cascade, base game)
        if (step === 0 && !this.inFreeSpins) {
          const modResult = await this.tryModifiers();
          if (modResult) continue;
        }
        break;
      }

      cascadeCount++;

      // Calculate win
      let stepWin = 0;
      for (const w of wins) stepWin += w.multiplier * betVal;
      const mult = MULTIPLIER_STEPS[Math.min(multIndex, MULTIPLIER_STEPS.length - 1)];
      stepWin *= mult;
      totalWin += stepWin;

      // Show win animation
      await this.animateWins(wins);
      sfx('win_sfx');

      // Update multiplier display
      this.multiplierLabel.text = `x${mult}`;
      if (multIndex > 0) sfx('multiplier_sfx');

      // Remove winning symbols (suck to center)
      await this.animateCascade(wins);
      sfx('cascade_sfx');

      // Gravity cascade — RTP governor decides if anti-cluster refill
      const allowMore = this.shouldAllowCascade(step, totalWin, betVal);
      this.grid = gravityCascade(this.grid, !allowMore);
      this.updateSymbolPositions();

      multIndex++;

      if (!allowMore) break;

      await this.delay(308);
    }

    // Update persistent multiplier for free spins
    if (this.inFreeSpins) {
      this.persistentMultIndex = multIndex;
    }

    // Check scatters for free spins trigger
    const scatters = countScatters(this.grid);
    if (scatters >= FREE_SPINS_TRIGGER && !this.inFreeSpins) {
      await this.showBonusTrigger();
      await this.startFreeSpins();
    }

    // Apply max win cap
    totalWin = Math.min(totalWin, betVal * MAX_WIN_MULTIPLIER);

    // RTP tracking + safety net
    _rtpState.wagered += betVal;
    if (totalWin > 0 && _rtpState.wagered > betVal * 200) {
      const projRtp = (_rtpState.returned + totalWin) / _rtpState.wagered;
      if (projRtp > TARGET_RTP_MAX * 1.03) {
        totalWin *= TARGET_RTP / projRtp;
      } else if (projRtp < TARGET_RTP_MIN * 0.93) {
        totalWin *= Math.min(TARGET_RTP / Math.max(projRtp, 0.01), 1.5);
      }
    }
    totalWin = Number(totalWin.toFixed(2));
    _rtpState.returned += totalWin;

    // Credit win
    this.balance += totalWin;
    this.balanceLabel.text = `$${this.balance.toFixed(2)}`;

    if (totalWin > 0) {
      this.winLabel.text = `WIN: $${totalWin.toFixed(2)}`;
      if (totalWin >= betVal * 20) sfx('bigwin_sfx');
    }

    // Reset multiplier display (persist in free spins)
    if (this.inFreeSpins) {
      const persistMult = MULTIPLIER_STEPS[Math.min(this.persistentMultIndex, MULTIPLIER_STEPS.length - 1)];
      this.multiplierLabel.text = `x${persistMult}`;
    } else {
      this.currentMultIndex = 0;
      this.multiplierLabel.text = 'x1';
    }

    // Free spins management
    if (this.inFreeSpins) {
      this.freeSpinsLeft--;
      this.freeSpinsTotalWin += totalWin;
      this.fsLabel.text = `FREE SPINS: ${this.freeSpinsLeft}  |  WIN: $${this.freeSpinsTotalWin.toFixed(2)}`;

      if (this.freeSpinsLeft <= 0) {
        await this.endFreeSpins();
      }
    }

    this.fsm?.transition('idle');

    // Auto-continue free spins
    if (this.inFreeSpins && this.freeSpinsLeft > 0) {
      await this.delay(333);
      this.onSpinTap();
    }
  }

  /* ─── RTP Cascade Governor ─────────────────────────────── */
  private shouldAllowCascade(depth: number, currentWin: number, bet: number): boolean {
    if (depth === 0) return true; // always allow first cascade evaluation

    const cascadeTable = this.inFreeSpins ? CASCADE_CONTINUE_FREE : CASCADE_CONTINUE_BASE;
    const baseProb = cascadeTable[Math.min(depth - 1, cascadeTable.length - 1)];

    // Not enough data — use base probability
    if (_rtpState.wagered < bet * 200) return Math.random() < baseProb;

    const currentRtp = _rtpState.returned / Math.max(_rtpState.wagered, 1);

    let adjustedProb = baseProb;
    if (currentRtp > TARGET_RTP_MAX) {
      const excess = (currentRtp - TARGET_RTP) / TARGET_RTP;
      adjustedProb = baseProb * Math.max(0.05, 1 - excess * 4);
    } else if (currentRtp < TARGET_RTP_MIN) {
      const deficit = (TARGET_RTP - currentRtp) / TARGET_RTP;
      adjustedProb = Math.min(0.95, baseProb * (1 + deficit * 3));
    }

    return Math.random() < adjustedProb;
  }

  /* ─── Modifiers ────────────────────────────────────────── */
  private async tryModifiers(): Promise<boolean> {
    // Time Shift
    if (Math.random() < TIME_SHIFT_CHANCE) {
      const ring = Math.floor(Math.random() * NUM_RINGS);
      const dir = Math.random() < 0.5 ? 1 : -1;
      const old = [...this.grid[ring]];
      for (let s = 0; s < NUM_SECTORS; s++)
        this.grid[ring][(s + dir + NUM_SECTORS) % NUM_SECTORS] = old[s];
      this.updateSymbolPositions();
      await this.delay(200);
      const wins = findClusters(this.grid);
      if (wins.length > 0) return true;
    }
    // Supernova
    else if (Math.random() < SUPERNOVA_CHANCE) {
      for (let r = 0; r < NUM_RINGS; r++)
        for (let s = 0; s < NUM_SECTORS; s++)
          if (LOW_IDS.includes(this.grid[r][s])) this.grid[r][s] = 0;
      this.grid = gravityCascade(this.grid);
      this.updateSymbolPositions();
      await this.delay(267);
      return true;
    }
    return false;
  }

  /* ─── Free Spins ───────────────────────────────────────── */
  private async startFreeSpins() {
    this.inFreeSpins = true;
    this.freeSpinsLeft = FREE_SPINS_COUNT;
    this.freeSpinsTotalWin = 0;
    this.persistentMultIndex = 0;
    this.fsLabel.visible = true;
    this.fsLabel.text = `FREE SPINS: ${this.freeSpinsLeft}`;

    // Visual change
    if (this.bgFreespinsSprite) {
      this.bgSprite.visible = false;
      this.bgFreespinsSprite.visible = true;
    }
    if (this.centerBlackhole) this.centerBlackhole.visible = false;
    if (this.centerSun) this.centerSun.visible = true;

    try { game.audio.playMusic('bgm_freespins', 500); } catch (_) {}
  }

  private async endFreeSpins() {
    const totalWon = this.freeSpinsTotalWin;
    this.inFreeSpins = false;
    this.fsLabel.visible = false;
    this.persistentMultIndex = 0;

    // Visual restore
    if (this.bgFreespinsSprite) {
      this.bgSprite.visible = true;
      this.bgFreespinsSprite.visible = false;
    }
    if (this.centerBlackhole) this.centerBlackhole.visible = true;
    if (this.centerSun) this.centerSun.visible = false;

    try { game.audio.playMusic('bgm', 500); } catch (_) {}

    // Show summary with total win
    if (totalWon > 0) {
      await this.showBonusSummary(totalWon);
    }
  }

  /* ─── Orbital Synchronization ──────────────────────────── */
  private applyOrbitalSync() {
    // Pick 2 random different rings
    const ringA = Math.floor(Math.random() * NUM_RINGS);
    let ringB = Math.floor(Math.random() * NUM_RINGS);
    while (ringB === ringA) ringB = Math.floor(Math.random() * NUM_RINGS);

    // Copy ringA symbols to ringB for guaranteed radial wins
    for (let s = 0; s < NUM_SECTORS; s++) {
      this.grid[ringB][s] = this.grid[ringA][s];
    }
  }

  /* ─── Force scatters ───────────────────────────────────── */
  private forceScatters(count: number) {
    const positions: Array<[number, number]> = [];
    while (positions.length < count) {
      const r = Math.floor(Math.random() * NUM_RINGS);
      const s = Math.floor(Math.random() * NUM_SECTORS);
      if (!positions.some(([pr, ps]) => pr === r && ps === s)) {
        positions.push([r, s]);
      }
    }
    for (const [r, s] of positions) this.grid[r][s] = SCATTER_ID;
  }

  /* ═══ Animations ═══════════════════════════════════════ */
  private async animateRingsSpin(): Promise<void> {
    // Animate each ring rotating and fading out
    const promises: Promise<void>[] = [];
    for (let r = 0; r < NUM_RINGS; r++) {
      const rotations = 2 + r; // outer rings spin more
      const duration = 400 + r * 133; // 1.5x faster
      promises.push(this.animateRingRotation(r, rotations, duration));
    }
    await Promise.all(promises);
  }

  private animateRingRotation(ring: number, rotations: number, duration: number): Promise<void> {
    return new Promise(resolve => {
      const totalAngle = rotations * Math.PI * 2;

      let elapsed = 0;
      const step = 16;
      const animate = () => {
        elapsed += step;
        const progress = Math.min(elapsed / duration, 1);
        // Ease out cubic
        const eased = 1 - Math.pow(1 - progress, 3);
        const currentAngle = totalAngle * eased;

        // Fade out in first 30%, stay hidden rest
        const fadeAlpha = progress < 0.3 ? 1 - (progress / 0.3) : 0;

        for (let s = 0; s < NUM_SECTORS; s++) {
          const baseAngle = (s / NUM_SECTORS) * Math.PI * 2 - Math.PI / 2;
          const angle = baseAngle + currentAngle;
          const r = this.ringRadii[ring];
          const x = this.centerX + Math.cos(angle) * r;
          const y = this.centerY + Math.sin(angle) * r;
          const sprite = this.symbolSprites[ring]?.[s];
          const fallback = this.symbolFallbacks[ring]?.[s];
          if (sprite) {
            sprite.position.set(x, y);
            sprite.alpha = fadeAlpha;
          }
          if (fallback) {
            fallback.alpha = fadeAlpha;
            if (fallback.visible) {
              const symDef = getSymbolDef(this.grid[ring][s]);
              this.drawFallbackSymbol(fallback, x, y, this.cellRadius, symDef?.color ?? 0x666666, symDef?.id ?? 0);
            }
          }
        }

        if (progress < 1) {
          setTimeout(animate, step);
        } else {
          resolve();
        }
      };
      animate();
    });
  }

  /** Update textures to match new grid, then reveal symbols by spinning them in on their orbits */
  private async revealNewSymbols(): Promise<void> {
    // Set all symbols invisible and update textures
    for (let r = 0; r < NUM_RINGS; r++) {
      for (let s = 0; s < NUM_SECTORS; s++) {
        const sprite = this.symbolSprites[r]?.[s];
        const fallback = this.symbolFallbacks[r]?.[s];
        if (sprite) sprite.alpha = 0;
        if (fallback) fallback.alpha = 0;
      }
    }
    this.updateSymbolPositions();

    // Spin-in: each ring spins from an offset angle to its final position while fading in
    // Outer rings appear first and spin faster
    const ringPromises: Promise<void>[] = [];
    for (let r = NUM_RINGS - 1; r >= 0; r--) {
      const ringIndex = (NUM_RINGS - 1) - r; // 0 for outermost, increases inward
      const delayMs = ringIndex * 60; // stagger: outer ring first, then inner
      ringPromises.push(this.spinInRing(r, delayMs));
    }
    await Promise.all(ringPromises);
  }

  /** Animate a single ring spinning into its final position */
  private spinInRing(ring: number, delayMs: number): Promise<void> {
    return new Promise(resolve => {
      const spinAngle = (1.5 + ring * 0.5) * Math.PI * 2; // spin-in rotations
      const dur = 350 + ring * 50; // inner rings slightly slower
      const step = 16;
      let elapsed = -delayMs; // negative = waiting for delay

      const animate = () => {
        elapsed += step;
        if (elapsed < 0) {
          setTimeout(animate, step);
          return;
        }
        const progress = Math.min(elapsed / dur, 1);
        // Ease out back for a satisfying landing
        const t = progress;
        const c1 = 1.4;
        const eased = 1 + (c1 + 1) * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
        const currentOffset = spinAngle * (1 - eased); // decreasing offset

        // Fade in: quick ramp from 0 to 1 in first 60% of animation
        const alpha = Math.min(progress / 0.6, 1);

        // Scale: start small, grow to full size
        const scale = 0.3 + 0.7 * Math.min(progress / 0.5, 1);

        for (let s = 0; s < NUM_SECTORS; s++) {
          const baseAngle = (s / NUM_SECTORS) * Math.PI * 2 - Math.PI / 2;
          const angle = baseAngle + currentOffset;
          const radius = this.ringRadii[ring];
          const x = this.centerX + Math.cos(angle) * radius;
          const y = this.centerY + Math.sin(angle) * radius;
          const sprite = this.symbolSprites[ring]?.[s];
          const fallback = this.symbolFallbacks[ring]?.[s];
          if (sprite) {
            sprite.position.set(x, y);
            sprite.alpha = alpha;
            sprite.scale.set(scale * (this.cellRadius * 2) / Math.max(sprite.texture.width, sprite.texture.height, 1));
          }
          if (fallback) {
            fallback.alpha = alpha;
            if (fallback.visible) {
              const symDef = getSymbolDef(this.grid[ring][s]);
              this.drawFallbackSymbol(fallback, x, y, this.cellRadius * scale, symDef?.color ?? 0x666666, symDef?.id ?? 0);
            }
          }
        }

        if (progress < 1) {
          setTimeout(animate, step);
        } else {
          // Ensure final positions are exact
          for (let s = 0; s < NUM_SECTORS; s++) {
            const pos = this.cellPosition(ring, s);
            const sprite = this.symbolSprites[ring]?.[s];
            const fallback = this.symbolFallbacks[ring]?.[s];
            if (sprite) {
              sprite.position.set(pos.x, pos.y);
              sprite.alpha = 1;
            }
            if (fallback) fallback.alpha = 1;
          }
          resolve();
        }
      };
      animate();
    });
  }

  private async animateWins(wins: ClusterWin[]): Promise<void> {
    // Highlight winning symbols with golden glow
    const visuals: Graphics[] = [];
    for (const w of wins) {
      for (const [r, s] of w.positions) {
        const pos = this.cellPosition(r, s);
        const glow = new Graphics();
        glow.circle(pos.x, pos.y, this.cellRadius + 4);
        glow.stroke({ color: 0xffdd00, width: 3, alpha: 0.9 });
        glow.circle(pos.x, pos.y, this.cellRadius + 8);
        glow.stroke({ color: 0xffdd00, width: 1, alpha: 0.4 });
        this.winOverlay.addChild(glow);
        visuals.push(glow);
      }
    }

    // Draw constellation lines between connected symbols
    for (const w of wins) {
      for (let i = 0; i < w.positions.length - 1; i++) {
        const [r1, s1] = w.positions[i];
        const [r2, s2] = w.positions[i + 1];
        const p1 = this.cellPosition(r1, s1);
        const p2 = this.cellPosition(r2, s2);
        const line = new Graphics();
        line.moveTo(p1.x, p1.y);
        line.lineTo(p2.x, p2.y);
        line.stroke({ color: 0xffdd00, width: 2, alpha: 0.5 });
        this.winOverlay.addChild(line);
        visuals.push(line);
      }
    }

    await this.delay(615);

    // Clean up
    for (const v of visuals) this.winOverlay.removeChild(v);
  }

  private async animateCascade(wins: ClusterWin[]): Promise<void> {
    // Animate symbols being sucked toward center
    const promises: Promise<void>[] = [];
    for (const w of wins) {
      for (const [r, s] of w.positions) {
        const sprite = this.symbolSprites[r]?.[s];
        const fallback = this.symbolFallbacks[r]?.[s];
        if (sprite?.visible) {
          promises.push(this.tweenToCenter(sprite));
        }
        if (fallback?.visible) {
          promises.push(this.tweenGraphicsToCenter(fallback, r, s));
        }
        this.grid[r][s] = 0;
      }
    }
    await Promise.all(promises);
  }

  private tweenToCenter(sprite: Sprite): Promise<void> {
    return Tween.to(sprite, { x: this.centerX, y: this.centerY, alpha: 0 }, 460, Easing.easeInQuad).then(() => {
      sprite.alpha = 1;
    });
  }

  private tweenGraphicsToCenter(g: Graphics, ring: number, sector: number): Promise<void> {
    return new Promise(resolve => {
      let elapsed = 0;
      const duration = 460;
      const startPos = this.cellPosition(ring, sector);
      const step = 16;

      const animate = () => {
        elapsed += step;
        const t = Math.min(elapsed / duration, 1);
        const eased = t * t; // ease in
        const x = startPos.x + (this.centerX - startPos.x) * eased;
        const y = startPos.y + (this.centerY - startPos.y) * eased;
        g.alpha = 1 - eased;
        // Redraw at new position
        const symDef = getSymbolDef(this.grid[ring]?.[sector] || 0);
        this.drawFallbackSymbol(g, x, y, this.cellRadius * (1 - eased * 0.8), symDef?.color ?? 0x666666, symDef?.id ?? 0);

        if (t < 1) {
          setTimeout(animate, step);
        } else {
          g.alpha = 1;
          resolve();
        }
      };
      animate();
    });
  }

  /* ─── Utility ──────────────────────────────────────────── */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
