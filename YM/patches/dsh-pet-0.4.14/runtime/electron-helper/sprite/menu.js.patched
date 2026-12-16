/**
 * 右键菜单：打开/关闭、叶子动作派发，以及菜单里用到的自绘节点渲染。
 *
 * PetSprite 由 sprite.js 定义，本文件只往原型上挂方法，必须在其后加载。
 * 菜单结构与文案来自 shared-core（两端同一份）；这里只决定点下去之后做什么。
 * @module dsh-pet/runtime/electron-helper/sprite-menu
 */
'use strict';

// 菜单首项文案随宿主形态变：桌面应用唤起主窗口，独立模式打开本机 AI 设置页，web 宿主打开站点。
const OPEN_LABEL = { desktop: '打开软件', standalone: '打开 AI 设置', web: '打开网站' };

/** 睡觉拒绝台词的气泡时长（ms）：比默认 10s 略短，它只是「被打扰了」的一句回绝。 */
const SLEEP_REFUSE_BUBBLE_MS = 8000;

Object.assign(PetSprite.prototype, {
  onContextMenu(e) {
    const d = this.dragState;
    if (d.active || d.dragging || this.justDragged || this.menuOpen || this.menuPending) return;
    e.preventDefault();
    // 打开菜单要等余额服务商目录：坐标必须在事件对象还有效时取出，连按右键也不叠开第二个。
    this.menuPending = true;
    void this.openContextMenu(e.clientX, e.clientY)
      .catch((err) => {
        console.warn('[dsh-pet] 打开右键菜单异常', err);
      })
      .finally(() => {
        this.menuPending = false;
      });
  },

  /** 打开右键菜单：先取余额服务商目录（「查询列表」子菜单用），再按默认结构挂载。 */
  async openContextMenu(clientX, clientY) {
    this.stopThrow(); // 菜单弹出前停住飞行中的宠物
    this.stopMove(); // 菜单悬停期间宠物不漫游
    // 桌面专属工具根项 + 共享菜单树（动作 → 分类 → 具体动画）。碎碎念/对话无条件显示：手动触发
    // 不受 whisperEnabled 限制（该字段只影响自动轮询）。首项文案与去向随宿主形态变，见 OPEN_LABEL。
    // 顺序：打开软件 / 余额 / 查询列表 / 待办 / 碎碎念 / 对话 / 配图 / 睡觉 → 动作树 → 显示位置 / 重载配置 / 回到初始位置。
    const providers = await S.fetchBalanceProviders(BASE + '/balance/providers');
    if (this.menuOpen) return; // 等目录期间已被打开（理论上进不来，防一手）
    const balanceList = providers ? S.balanceProvidersBranch(providers) : null;
    const tools = [
      {
        label: OPEN_LABEL[OPEN_TARGET],
        action: 'open-site',
        hint: OPEN_SHORTCUT_HINT,
      },
      // 「查看余额」无条件显示：关了 balanceEnabled 的宠物也能点，手动请求不受开关限制，点了一定给答复。
      { label: S.MENU_LABELS['show-balance'], action: 'show-balance' },
      // 「查询列表」：两端的服务商目录同源；拿不到目录时整项不出现，不弹空子菜单。
      ...(balanceList ? [balanceList] : []),
      // 「查询天气」与余额同一类：宿主强制刷新并写 sections.env，气泡由 /state 驱动。
      { label: S.MENU_LABELS['show-environment'], action: 'show-environment' },
      // 「待办事项」是待办面板的唯一入口（单击宠物不再弹面板），排在余额之后。
      { label: S.MENU_LABELS.todo, action: 'todo', hint: S.TODO_HOTKEY_HINT },
      // 「笔记」紧跟待办：两者是同一件事的两面（什么时候做什么 / 这件事怎么做的）。
      { label: S.MENU_LABELS.note, action: 'note', hint: S.NOTE_HOTKEY_HINT },
      { label: S.MENU_LABELS.whisper, action: 'whisper' },
      { label: S.MENU_LABELS.chat, action: 'chat', hint: S.CHAT_HOTKEY_HINT },
      { label: '识别桌面', action: 'recognize-desktop', hint: '截取当前屏幕，让大肥鱼看看桌面上有什么' },
      {
        label: '自动看屏搭话：' + (typeof this.autoScreenEnabled === 'function' && this.autoScreenEnabled() ? '开' : '关'),
        action: 'toggle-auto-screen',
        hint: '每 2 分钟最多主动搭话一次，画面有变化才会说',
      },
    ];
    // 「配图」：与浏览器端同一份分支（纳入对话的配图 / 其他），点一张就用它说一句；没有可用图时
    // 返回 null，整项不出现。数据来自拍平层吹入的条目级字段（this.pet.memes / chatImageEnabled /
    // chatImageLimit），与网页端同一个 flattenConfigPets；缩略图走 BASE 的 /pic/memes 绝对地址
    // （桌面窗口是 file://，相对路径取不到图）。
    const memeBranch = S.buildMemeBranch(this.pet, (name) => S.memeThumbUrl(BASE, this.pet.assetRoot, name));
    if (memeBranch) tools.push(memeBranch);
    // 睡觉/起来：睡着时这一项是「起来」（点它等于叫醒），醒着时是「睡觉」。两种文案共用一个位置，
    // 排在「配图」之后、动作树之前（与浏览器端的菜单同一排法）。
    // 该条目没配 animations.sleep 就整项不出现——与配置注释「不写 = 没有睡觉功能」一致。
    if (Array.isArray(this.animations.sleep) && this.animations.sleep.length > 0) {
      if (this.sleeping) tools.push({ label: '起来', action: 'wake', hint: S.SLEEP_HOTKEY_HINT });
      else tools.push({ label: '睡觉', action: 'sleep', hint: S.SLEEP_HOTKEY_HINT });
    }
    // 动作树之后是维护类：显示位置 → 重载配置 → 回到初始位置。
    const tail = [
      // 显示位置（仅网页/仅桌面/两者/都不）：改这只宠物的 display 配置，由宿主重载生效。
      // 与浏览器端注入同一份子菜单，两端文案与取值不会漂移。不就地开关窗：窗口是进程启动时按
      // DSH_PET_PETS 一次性建的，就地增删既改不了磁盘配置也改不了窗口数量。
      S.displayMenuBranch(),
      // 重载配置：请宿主重启桌面 Helper，全部窗口按最新配置重建。维护动作，排在回到初始位置之前。
      { label: S.MENU_LABELS.reload, action: 'reload' },
      { label: S.MENU_LABELS.home, action: 'home' },
    ];
    // 第三方菜单项统一收在「更多」下：label 唯一的直接平铺，label 重名的按 owner 分子菜单。
    // 放在最后——「更多」不插在工具项与动作之间。
    const more = S.buildMoreBranch(this.menuItems);
    // 条目级 menu 决定一级显示哪些项、什么顺序；没配（或空数组）时原样返回，默认菜单不变。
    const tree = S.applyMenuConfig(
      tools.concat(S.buildMenuTree(this.animations), tail, more ? [more] : []),
      this.pet.menu,
    );
    if (!tree.length) return;
    this.menuOpen = true;
    this.setInteractive(true); // 菜单是窗口内 DOM：悬停期间整窗保持可交互，关闭后恢复命中区穿透
    this.syncInputBusy();
    window.__dshPetDebug.menuOpen = true;
    const m = S.mountContextMenu({
      tree,
      x: clientX,
      y: clientY,
      // 只允许在「窗口 ∩ 工作区」内显示：宠物贴边时外扩余量伸出屏幕，菜单走进那里会被 OS 裁掉
      clamp: this.visibleClampRect(),
      onAction: (leaf) => this.onMenuAction(leaf),
      // 菜单被点外/Esc 关闭（非菜单项路径）：同样复位可交互标记，恢复命中区判定
      onClose: () => {
        this.menuOpen = false;
        window.__dshPetDebug.menuOpen = false;
        this.syncInputBusy();
        if (!this.inputBusy()) this.setInteractive(false);
      },
    });
    this.menuClose = m.close;
    this.syncInputRegions(); // mountContextMenu 完成布局后才能读取菜单矩形
  },

  /** keepFacing = 调用方已显式指定朝向：跳过下面「文字类动画点播前强制朝左」的镜像修正，显式值优先。 */
  onMenuAction(leaf, keepFacing, fromHost) {
    this.closeMenu();
    if (!leaf || typeof leaf !== 'object') return;
    // 睡觉：打扰类动作在点击这一刻就拒绝——弹一句台词，什么都不执行。持锁时让路（锁=控制权交给第三方）。
    // 对话弹窗、待办面板、点播动画都是渲染端行为，宿主闸门拦不到；两端用同一份放行判定。
    if (this.sleeping && !this.frozen && !fromHost && !S.isSleepAllowedAction(leaf.action)) {
      const pool = Array.isArray(this.pet.sleepRefuseTexts) ? this.pet.sleepRefuseTexts : [];
      const text = pool[Math.floor(Math.random() * pool.length)];
      if (text !== undefined) this.showWhisper(text, undefined, undefined, SLEEP_REFUSE_BUBBLE_MS, false);
      return;
    }
    if (leaf.action === 'third-party') {
      // 第三方菜单项：只把 (owner, label) 交给宿主，具体做什么由注册方自己查 /menu/events。
      // 带上宠物 id——同一条菜单项在不同宠物上被点，注册方要能分辨是哪只。
      if (leaf.owner) {
        S.postAction(BASE + '/menu/click', { owner: leaf.owner, label: leaf.label, pet: this.pet.id }).catch(() => {
          /* 上报失败不影响本地：注册方下次轮询自然拿不到这次触发 */
        });
      }
      return;
    }
    if (leaf.action === 'open-site') {
      // 桌面形态叫回宿主主窗口（经协议，协议名来自配置）；其余形态交给系统默认浏览器打开已鉴权地址。
      if (S.chooseOpenAction(OPEN_TARGET) === 'reveal') {
        if (window.petBridge) window.petBridge.focusDshHost(config.revealScheme);
      } else if (window.petBridge) window.petBridge.openDshSite(ORIGIN);
      return;
    }
    if (leaf.action === 'show-balance') {
      this.showBalanceFromMenu(); // 立即拉余额并展示（无需等 1s 触发轮询，展示路径与周期触发一致）
      return;
    }
    if (leaf.action === 'show-balance-provider') {
      // 「查询列表」点的那一家：只覆盖本次刷新用的服务商，不写配置；未注册时余额叶子回 unsupported。
      this.showBalanceFromMenu(leaf.provider);
      return;
    }
    if (leaf.action === 'show-environment') {
      this.showEnvironmentFromMenu(); // 强制刷新并展示（绕过宿主缓存，理由见该方法注释）
      return;
    }
    if (leaf.action === 'sleep' || leaf.action === 'wake') {
      // 只发请求，画面等 sleep 叶子回来才动：三段名与时机都由宿主/渲染端状态机决定（见 setSleep）
      this.postSleepAction(leaf.action);
      return;
    }
    if (leaf.action === 'whisper') {
      // leaf.image 只在「配图」菜单的子项上出现：指定这一句用哪张图，其余入口不带（仍随机抽图）。
      this.showWhisperFromMenu(leaf.image); // 立即让 host 强制新生成一句并展示（绕过节流；展示路径与周期触发一致）
      return;
    }
    if (leaf.action === 'chat') {
      this.showChatFromMenu(); // 打开对话弹窗（记忆经 host /chat 读写，浏览器/桌面同一实例共享）
      return;
    }
    if (leaf.action === 'recognize-desktop') {
      void this.recognizeDesktop(); // 截一张当前屏幕，自动带图提问，走当前 DeepSeek 对话模型
      return;
    }
    if (leaf.action === 'toggle-auto-screen') {
      if (typeof this.toggleAutoScreen === 'function') this.toggleAutoScreen();
      return;
    }
    if (leaf.action === 'todo') {
      this.toggleTodo(); // 打开待办面板（右键菜单入口）
      return;
    }
    if (leaf.action === 'note') {
      this.toggleNote(); // 打开笔记面板（右键菜单入口）
      return;
    }
    if (leaf.action === 'home') {
      this.goHome(); // 停漫游/移动，清会话位置，回配置角落
      return;
    }
    if (leaf.action === 'set-display') {
      this.setPetDisplay(leaf.display); // 改这只宠物的显示位置：写 display 配置，由宿主重载生效
      return;
    }
    if (leaf.action === 'reload') {
      this.reloadDesktop(); // 请宿主重启桌面 Helper：全部桌面宠物窗口按最新配置重建
      return;
    }
    if (!leaf.anim) return;
    // 回执归属：这一段若来自第三方点播，编号跟着换源走（自播动画传 null）
    const playbackId = typeof leaf.playbackId === 'string' && leaf.playbackId ? leaf.playbackId : null;
    // 文字类（noMirror）朝右是镜像的：点播前强制朝左，避免文字镜像。keepFacing 时跳过（显式值优先）。
    if (!keepFacing && S.isNoMirrorAnimation(this.animations.categories, leaf.anim) && this.facing === 'right') {
      this.facing = 'left';
    }
    // 点播移动动画：走真实移动（与随机游走同一套），只有「选哪个动画」由菜单决定；挪不动则退化纯播放。
    if (this.animations.moves.actions.some((a) => a.name === leaf.anim)) {
      const moved = this.tryMove(leaf.anim, playbackId);
      if (moved === false) this.playOnce(leaf.anim, playbackId);
      // moved === true = 已有移动/抛掷在进行中（没换源）：本段不会真的播起来 → 如实回 failed/busy
      else if (moved === true && playbackId) this.reportPlayback(playbackId, 'failed', 'busy');
      return;
    }
    this.playOnce(leaf.anim, playbackId);
  },

  closeMenu() {
    if (this.menuClose) {
      this.menuClose();
      this.menuClose = null;
    }
    this.menuOpen = false;
    window.__dshPetDebug.menuOpen = false;
    this.syncInputBusy(); // 菜单关：若没有别的占用（拖拽/弹窗）则交还常规判定
    if (!this.inputBusy()) this.setInteractive(false);
  },

  // 「查看余额」菜单：POST 动作让宿主刷新余额。结果这里什么都不用做——写叶子会让版本号变，
  // 挂着的长轮询那一拍立刻返回并展示（同一展示路径）。数据只有一个出口（S），菜单只负责让它刷新。
  // 不做 balanceEnabled 门控：手动请求不受开关限制，关了余额的宠物被点一次也该看到数据。
  // 带 pet：这次只让被点的那只弹（宿主写进叶子的归属）；surface=desktop = 本窗口就是桌面端。
  // provider 给了就用那一家查（「查询列表」的子项），只覆盖本次刷新；缺省按配置 → 跟随当前对话服务商。
  showBalanceFromMenu(provider) {
    const pick = provider ? '&provider=' + encodeURIComponent(provider) : '';
    S.postAction(BALANCE_URL + '?pet=' + encodeURIComponent(this.pet.id) + '&surface=desktop' + pick)
      .then((ok) => {
        if (!ok) console.warn('[dsh-pet] 菜单查看余额：刷新动作未成功' + (provider ? ' provider=' + provider : ''));
      })
      .catch((e) => {
        console.error('[dsh-pet] 菜单查看余额异常', e);
      });
  },

  // 「查询天气」菜单：与余额同一条路——POST 动作让宿主强制刷新并写 sections.env，
  // 本端什么都不用做，叶子变了由轮询分发到 showEnvNow。fresh=1 是用户点这个按钮的唯一意义：
  // 平时对话走缓存（天气 1 小时），手动查必须拿现在的。
  showEnvironmentFromMenu() {
    S.postAction(ENVIRONMENT_URL + '?pet=' + encodeURIComponent(this.pet.id) + '&surface=desktop&fresh=1')
      .then((ok) => {
        if (!ok) console.warn('[dsh-pet] 菜单查询天气：刷新动作未成功 pet=' + this.pet.id);
      })
      .catch((e) => {
        console.error('[dsh-pet] 菜单查询天气异常', e);
      });
  },

  // 「碎碎念」菜单：POST 动作让宿主立即新生成一句（写进 S）。动作不回文本，文本随版本号变化由
  // 挂着的长轮询送达。手动触发不受 whisperEnabled 限制（该字段只关自动周期）。
  // image 给了就只用这张（「配图」菜单点的是具体某张）：不在池内宿主回 unknown-image，本端只记日志。
  showWhisperFromMenu(image) {
    // surface 必填：本窗口就是桌面端
    // 桌面窗口是 file://，语音接口得走 bridge 绝对地址；念不念由 say.voiceTo 决定，
    // 本端身份在启动时已经 S.setSurface('desktop') 登记过。
    S.setVoiceBase(BASE);
    // 图名是配置里的中文键，必须编码（可能含空格与全角字符）
    const pic = image ? '&image=' + encodeURIComponent(image) : '';
    S.postAction(WHISPER_URL + '?pet=' + encodeURIComponent(this.pet.id) + '&surface=desktop' + pic)
      .then((ok) => {
        if (!ok)
          console.warn('[dsh-pet] 菜单碎碎念：生成动作未成功 pet=' + this.pet.id + (image ? ' image=' + image : ''));
      })
      .catch((e) => {
        console.warn('[dsh-pet] 菜单碎碎念异常', e);
      });
  },

  // 「对话」菜单：最简输入框（shared 组件）——回车发送后弹窗消失，回复用碎碎念同款显示（说话动画 +
  // 气泡 10s），只多一步用户输入。记忆经宿主 /chat 读写，同一实例的浏览器与桌面共享。
  // 弹窗跟随身体命中区 this.hit（桌宠在视频中间，视频框右上角 ≠ 宠物右上角），超出视口自动夹回；
  // 弹窗是窗口内 DOM，期间整窗保持可交互，关闭后恢复命中区穿透。
  /** 悬停时粘贴一张图：弹窗没开就带着图打开，开着就塞进去；纯文字交给系统自己处理。 */
  onPasteImage(e) {
    if (!this.hoverBody) return;
    // 焦点在输入框里是正常粘贴，抢了会把文字粘丢——那种情况弹窗自己会接
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) return;
    const file = S.firstImageFromClipboard(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    if (this.chatMount) {
      void this.chatMount.setImageFile(file);
      return;
    }
    this.showChatFromMenu(file);
  },

  /** 截一帧（主进程取宠物所在屏）；形状与浏览器侧 EncodedImage 一致，拿不到就抛给调用方决定。 */
  async captureEncoded(fast = false) {
    if (!window.petBridge || typeof window.petBridge.captureScreen !== 'function') {
      throw new Error('当前环境不支持截屏');
    }
    const shot = await window.petBridge.captureScreen(fast ? { fast: true } : undefined);
    if (!shot) throw new Error('没有取到屏幕画面');
    return {
      base64: shot.data,
      mediaType: shot.mediaType,
      bytes: shot.bytes,
      width: shot.width,
      height: shot.height,
      resized: true,
      previewUrl: 'data:' + shot.mediaType + ';base64,' + shot.data,
    };
  },

  /** 截图快捷键：弹窗开着就把图塞进当前弹窗，没开就带着图打开；截不到也开弹窗把原因写出来。 */
  async screenshotFromShortcut() {
    let encoded;
    try {
      encoded = await this.captureEncoded();
    } catch (error) {
      const reason = '截屏失败：' + (error && error.message ? error.message : error);
      if (this.chatMount) {
        this.chatMount.flash(reason);
        return;
      }
      this.showChatFromMenu();
      if (this.chatMount) this.chatMount.flash(reason);
      return;
    }
    if (this.chatMount) {
      this.chatMount.setEncoded(encoded);
      return;
    }
    this.showChatFromMenu(undefined, encoded);
  },

  /**
   * 用户明确触发的“识别桌面”：只截当前这一帧，不持续录屏。
   * 截图作为本轮对话图片发送给当前 chatModel（DeepSeek Account），
   * 复用现有图片编码、附件落盘、记忆与气泡回复链路。
   */
  async recognizeDesktop() {
    // 等一帧让刚关闭的右键菜单从屏幕上消失，避免把菜单截进去。
    await new Promise((resolve) => window.setTimeout(resolve, 180));
    let encoded;
    try {
      encoded = await this.captureEncoded();
    } catch (error) {
      const reason = '截屏失败：' + (error && error.message ? error.message : error);
      if (this.chatMount) {
        this.chatMount.flash(reason);
        return;
      }
      this.showChatFromMenu();
      if (this.chatMount) this.chatMount.flash(reason);
      return;
    }
    // 总开一个干净的对话，不把截图塞进用户正在写的半句话里。
    if (this.chatMount) {
      this.chatMount.close();
      this.chatMount = null;
    }
    this.showChatFromMenu(undefined, encoded);
    const mount = this.chatMount;
    if (!mount || !mount.el) return;
    const input = mount.el.querySelector('textarea.dsh-pet-chat-input') || mount.el.querySelector('textarea');
    if (!input) return;
    input.value = '看看我的桌面，识别一下屏幕上有什么：有哪些窗口、图标、文字或我正在做什么，用简短自然的中文告诉我。';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (typeof mount.refreshLayout === 'function') mount.refreshLayout();
    // 按真实回车路径发送：长度校验、图片等待状态与错误展示都由原有聊天层负责。
    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true,
    }));
  },

  showChatFromMenu(image, encoded) {
    if (this.chatMount) {
      // [DFY persistent chat patch] Keep the dialog open until the user
      // closes it with ×, Esc, or a click outside. Selecting 对话 again just
      // returns focus to the input.
      const input = this.chatMount.el && this.chatMount.el.querySelector
        ? this.chatMount.el.querySelector('textarea')
        : null;
      if (input) input.focus();
      return;
    }
    // 语音接口同样走 bridge 地址；念不念由 say.voiceTo 决定（本端身份启动时已 setSurface('desktop')）
    S.setVoiceBase(BASE);
    const m = S.mountChatDialog({
      petId: this.pet.id,
      baseUrl: BASE + '/chat',
      surface: 'desktop',
      getAnchor: () => {
        const hit = this.hit.getBoundingClientRect();
        return { x: Math.max(4, hit.right + 6), y: Math.max(4, hit.top + 6) };
      },
      // 拖拽落到宠物身上时直接带着图开弹窗
      ...(image ? { initialImage: image } : {}),
      // 截图快捷键：截到的帧是 base64，没有 File
      ...(encoded ? { initialEncoded: encoded } : {}),
      // 截屏：主进程取宠物所在屏的一帧（JPEG base64），形状与浏览器侧一致
      capture: () => this.captureEncoded(),
      // 弹窗同菜单：只允许在「窗口 ∩ 工作区」内显示，贴边时不被屏幕裁掉
      clamp: () => this.visibleClampRect(),
      onPlace: () => this.syncInputRegions(),
      onSent: () => {
        // 发送成功：回复已写进 S → 版本号变 → 挂着的长轮询立刻返回并弹气泡
        console.info('[dsh-pet] 对话已发送 pet=' + this.pet.id);
      },
      onClose: () => {
        this.chatMount = null;
        this.chatOpen = false;
        window.__dshPetDebug.chatOpen = false;
        this.syncInputBusy(); // 弹窗关：交还常规判定（菜单还开着的话仍保持忙）
        if (!this.menuOpen) this.setInteractive(false); // 无菜单时恢复命中区穿透
      },
    });
    this.chatMount = m;
    this.chatOpen = true; // 穿透守卫：弹窗期间整窗保持可交互
    window.__dshPetDebug.chatOpen = true;
    this.syncInputBusy();
    this.setInteractive(true);
  },

  // 快捷键「按住 M 说话」的两端：按下时若没有弹窗就先开一个，再让它开录；松开只收尾、不关窗，
  // 识别结果落进输入框等用户确认（不自动发送）。
  startHearChat() {
    if (!this.chatMount) this.showChatFromMenu();
    if (this.chatMount) this.chatMount.startHear();
  },

  stopHearChat() {
    if (this.chatMount) this.chatMount.stopHear();
  },

  // 待办面板开关：面板占气泡槽（优先级最高），期间整窗保持可交互，关闭后交还命中区穿透。
  // 与浏览器半侧共用 shared/todo/panel，只有接口基址不同（桌面是 file:// 页面，必须绝对地址）。
  toggleTodo() {
    if (this.todoPanel) {
      this.closeTodo();
      return;
    }
    const panel = S.createTodoPanel({
      baseUrl: BASE + '/todos',
      onClose: () => this.closeTodo(),
      // 点宠物本体不收起：拖它走是常见需求，收起就没法一边看清单一边挪位置。
      keepOpenOn: (target) => typeof target?.closest === 'function' && target.closest('.pet-hit') !== null,
      // 行内「📝 N」：切到笔记面板，并翻到这条待办名下的第一篇。
      onOpenNotesForTodo: (todoId) => this.openNotesForTodo(todoId),
      // 头部「打开笔记」：切到笔记面板的列表屏（不带定位，落回全部笔记）。
      onOpenNotes: () => this.openNotePanel(null),
    });
    // replaceChildren 而不是 appendChild：气泡里还留着上一次渲染的行（碎碎念/余额），
    // 而 renderBubble 在面板开着时会提前返回、走不到清空那一步，不清就会叠在面板上方。
    this.bubble.replaceChildren(panel.el);
    this.todoPanel = panel;
    this.todoOpen = true;
    window.__dshPetDebug.todoOpen = true;
    this.renderBubble();
    this.syncInputBusy();
    this.setInteractive(true);
  },

  // 收起待办面板：摘掉面板节点、撤掉气泡变体类，再把槽位交回正常判定。
  closeTodo() {
    const panel = this.todoPanel;
    if (!panel) return;
    panel.dispose();
    this.todoPanel = null;
    this.todoOpen = false;
    window.__dshPetDebug.todoOpen = false;
    this.renderBubble();
    if (!this.menuOpen && !this.chatOpen && !this.noteOpen) this.setInteractive(false);
  },

  // 笔记面板开关：与待办同款（占气泡槽、整窗可交互、关闭后交还穿透）。
  // 与浏览器半侧共用 shared/note/panel；桌面是 file:// 页面，接口必须给绝对地址。
  toggleNote() {
    if (this.notePanel) {
      this.closeNote();
      return;
    }
    this.openNotePanel(null);
  },

  // 从待办的「📝 N」进来：只给待办 id，具体是哪篇由笔记面板自己挑。
  openNotesForTodo(todoId) {
    this.openNotePanel(todoId);
  },

  // 从笔记跳回它关联的待办：关笔记、开待办。
  openTodoFromNote() {
    this.closeNote();
    if (!this.todoPanel) this.toggleTodo();
  },

  // 建笔记面板并放进气泡槽。todoId 非空表示要直接翻到那条待办名下的第一篇。
  openNotePanel(todoId) {
    // 两个面板互斥：已开着待办就先关掉，否则两个面板的节点会叠在同一个气泡里。
    if (this.todoPanel) this.closeTodo();
    const panel = S.createNotePanel({
      baseUrl: BASE + '/notes',
      // 待办清单只用来显示「关联『交周报』」与关联菜单，取不到也不影响笔记本身。
      todosUrl: BASE + '/todos',
      onClose: () => this.closeNote(),
      keepOpenOn: (target) => typeof target?.closest === 'function' && target.closest('.pet-hit') !== null,
      onOpenTodo: () => this.openTodoFromNote(),
      // 面板缩放由配置决定（外观与字体卡里的三档），与算窗口上边距用的是同一个值。
      scale: this.pet.notePanelScale,
    });
    this.bubble.replaceChildren(panel.el);
    this.notePanel = panel;
    this.noteOpen = true;
    window.__dshPetDebug.noteOpen = true;
    // 面板要先挂上再翻页：清单是异步拉的，showNotesForTodo 自己会在拉到后重试一次。
    if (todoId) panel.showNotesForTodo(todoId);
    this.renderBubble();
    this.syncInputBusy();
    this.setInteractive(true);
  },

  // 收起笔记面板：与 closeTodo 同款，只在没有别的浮层时交还穿透。
  closeNote() {
    const panel = this.notePanel;
    if (!panel) return;
    panel.dispose();
    this.notePanel = null;
    this.noteOpen = false;
    window.__dshPetDebug.noteOpen = false;
    this.renderBubble();
    if (!this.menuOpen && !this.chatOpen && !this.todoOpen) this.setInteractive(false);
  },

  // 「回到初始位置」菜单：停掉漫游/移动，清掉会话位置，回到配置角落
  goHome() {
    this.stopThrow();
    this.stopMove();
    this.customPos = null;
    this.position();
  },

  // 「重载配置」菜单：请宿主重启桌面 Helper，与设置页「保存」同一条重启路径（宿主 POST /reload →
  // syncDesktop）。不在渲染端就地重拉：窗口数量/display/size 由宿主按 DSH_PET_PETS 建，且全局轮询是
  // 一次性启动的（loopsStarted），就地重建会漏启新循环或留下旧定时器。
  // 本请求由即将被重启的进程发出，响应可能永远不回（宿主杀进程时回调地址已失效），故不 await、
  // 不重试，失败只记日志——重载本身就是把本进程换掉。
  reloadDesktop() {
    fetch(BASE + '/reload', { method: 'POST' }).catch((e) => {
      console.warn('[dsh-pet] 重载配置请求失败（宿主不可达？）', e);
    });
  },

  // 「显示位置」菜单：改这一只宠物的 display，写它自己的配置，再由宿主重载生效。取值直接来自菜单项，
  // 渲染端不做推导（当前状态以配置为准）。不就地开关窗：窗口是进程启动时按 DSH_PET_PETS 一次性建的。
  // 与 reloadDesktop 同一处境：选「仅网页/都不」时本进程会在重载中被换掉，故不 await、不重试。
  setPetDisplay(display) {
    if (!display) return;
    fetch(BASE + '/pet-display', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: this.pet.id, display }),
    }).catch((e) => {
      console.warn('[dsh-pet] 显示位置请求失败（宿主不可达？）', e);
    });
  },

  /**
   * 自定义节点树 → DOM（custom 形态的渲染器）。
   *
   * tag 与样式白名单在 shared 的解析层已裁过，这里只做映射：不用 innerHTML，文本走 createTextNode，
   * 第三方内容因而没有注入面。样式键是 camelCase，直接赋给 el.style 即可。
   */
  renderTree(node) {
    const el = document.createElement(node.tag);
    if (node.style) {
      for (const [key, value] of Object.entries(node.style)) el.style[key] = value;
    }
    if (node.tag === 'img') {
      el.src = node.src || '';
      el.alt = '';
      return el;
    }
    // 文本与子节点可同时存在：先文本、后子节点（与 textContent + appendChild 的顺序一致）
    if (node.text) el.appendChild(document.createTextNode(node.text));
    for (const child of node.children || []) el.appendChild(this.renderTree(child));
    return el;
  },
});

/* ===== DFY idle-attention patch =====
 * 无人理大肥鱼时的两档动作循环：
 *   15 分钟无直接互动 → 吃白饭
 *   20 分钟无直接互动 → 从「玩耍」里挑一段自己玩游戏
 * 只统计桌面大肥鱼这个窗口收到的直接互动（点击、拖动、右键、键盘、
 * 聊天输入、粘贴/拖图等）；本补丁不截屏、不访问网络、不调用模型。
 * 每次用户直接互动都会把计时归零；忙碌/冻结/睡觉/拖拽/菜单/第三方点播
 * 期间不会抢占动画，等下一拍空闲再播。最后互动时间存 localStorage，
 * 桌面助手重启后不会把之前没人理的时长完全忘掉。
 */
(() => {
  const EAT_AFTER_MS = 15 * 60 * 1000;
  const GAME_AFTER_MS = 20 * 60 * 1000;
  const CHECK_MS = 5000;
  const EAT_ACTIONS = ['吃白饭'];
  const GAME_ACTIONS = [
    '原地专心玩魔方',
    '原地蹲下玩玩具汽车',
    '玩游戏气急败坏',
    '下五子棋',
    '三球抛接',
    '踢毽子',
    '玩水枪',
    '抽陀螺',
  ];
  const STORAGE_PREFIX = 'dfy-idle-attention:';

  function categoryActionsOf(sprite) {
    const out = new Set();
    const categories = sprite && sprite.animations && sprite.animations.categories;
    if (Array.isArray(categories)) {
      for (const category of categories) {
        if (!category || !Array.isArray(category.actions)) continue;
        for (const name of category.actions) out.add(name);
      }
    }
    return out;
  }

  function storageKey(sprite) {
    return STORAGE_PREFIX + String(sprite && sprite.pet ? sprite.pet.id : 'main');
  }

  function readStored(sprite) {
    try {
      const raw = window.localStorage && window.localStorage.getItem(storageKey(sprite));
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0 && n <= Date.now() + 60 * 1000) return n;
    } catch {
      /* localStorage 不可用（file:// 限制）时退回仅本进程内存计时 */
    }
    return 0;
  }

  function writeStored(sprite, at) {
    try {
      if (window.localStorage) window.localStorage.setItem(storageKey(sprite), String(at));
    } catch {
      /* 忽略：不影响内存中的计时 */
    }
  }

  function touch(sprite) {
    const now = Date.now();
    sprite._idleLastAttention = now;
    sprite._idleStage = 'normal';
    // 打字时 keydown 很密，localStorage 写节流到 5 秒一次；内存中的计时每键都归零。
    if (!sprite._idleStoredAt || now - sprite._idleStoredAt >= 5000) {
      writeStored(sprite, now);
      sprite._idleStoredAt = now;
    }
  }

  function stageForIdle(ms) {
    if (ms >= GAME_AFTER_MS) return 'game';
    if (ms >= EAT_AFTER_MS) return 'eat';
    return 'normal';
  }

  function checkIdle(sprite) {
    if (!sprite || !sprite.ac || sprite.ac.signal.aborted) return;
    if (!sprite._idleLastAttention) return;
    const idleMs = Date.now() - sprite._idleLastAttention;
    const desired = stageForIdle(idleMs);
    if (desired === 'normal') {
      sprite._idleStage = 'normal';
      return;
    }
    if (sprite._idleStage !== desired) {
      const previous = sprite._idleStage || 'normal';
      sprite._idleStage = desired;
      console.info(
        `[dsh-pet] 空闲陪伴阶段：${previous} → ${desired}（${Math.round(idleMs / 60000)} 分钟无直接互动）pet=${sprite.pet.id}`,
      );
    }
    // 不抢正在进行的用户操作、占用锁、睡姿、拖拽或第三方点播。
    if (
      sprite.frozen ||
      sprite.sleeping ||
      sprite.dragState.active ||
      sprite.dragState.dragging ||
      sprite.justDragged ||
      sprite.menuOpen ||
      sprite.menuPending ||
      sprite.throwRef !== null ||
      sprite.playback !== null
    ) {
      return;
    }
    const available = categoryActionsOf(sprite);
    const pool = (desired === 'eat' ? EAT_ACTIONS : GAME_ACTIONS).filter((name) => available.has(name));
    if (pool.length === 0) return;
    // 当前正在播的已经是本阶段要播的动画：让它播完/循环，不每 5 秒重起一次。
    if (pool.includes(sprite.anim)) return;
    // 工作状态、余额、碎碎念等事件动画优先，不在它们的播放过程中抢占。
    if (
      sprite.animations &&
      sprite.animations.events &&
      typeof S.isEventAnim === 'function' &&
      S.isEventAnim(sprite.animations.events, sprite.anim)
    ) {
      return;
    }
    sprite.stopMove();
    const next = desired === 'eat' ? '吃白饭' : S.pick(pool, sprite.anim);
    sprite.playOnce(next);
    console.info(`[dsh-pet] 空闲陪伴动作 pet=${sprite.pet.id}：${next}（${desired === 'eat' ? '吃白饭阶段' : '自己玩游戏阶段'}）`);
  }

  function initIdleCycle(sprite) {
    if (!sprite || sprite._idleCycleInit) return;
    sprite._idleCycleInit = true;
    const stored = readStored(sprite);
    sprite._idleLastAttention = stored || Date.now();
    sprite._idleStoredAt = stored ? stored : 0;
    sprite._idleStage = stageForIdle(Date.now() - sprite._idleLastAttention);
    if (!stored) writeStored(sprite, sprite._idleLastAttention);
    // 本窗口只有一只宠物：任何直接输入（点她、拖她、右键、键盘/输入框、粘贴/拖图）
    // 都算“有人理”。用现有 AbortController，dispose 时自动解绑。
    const onInput = () => touch(sprite);
    for (const type of ['pointerdown', 'keydown', 'contextmenu', 'paste', 'drop']) {
      document.addEventListener(type, onInput, { capture: true, signal: sprite.ac.signal });
    }
    sprite._idleTimer = window.setInterval(() => checkIdle(sprite), CHECK_MS);
    // 如果 localStorage 记录的最后互动已经超过阈值，启动后很快进入对应阶段。
    window.setTimeout(() => checkIdle(sprite), 2000);
  }

  const basePlayIdle = PetSprite.prototype.playIdle;
  PetSprite.prototype.playIdle = function patchedPlayIdle() {
    initIdleCycle(this);
    return basePlayIdle.apply(this, arguments);
  };
  const baseDispose = PetSprite.prototype.dispose;
  PetSprite.prototype.dispose = function patchedDispose() {
    if (this._idleTimer !== null && this._idleTimer !== undefined) {
      window.clearInterval(this._idleTimer);
      this._idleTimer = null;
    }
    this._idleCycleInit = false;
    return baseDispose.apply(this, arguments);
  };

  // 测试/排查用只读入口；不参与正常功能。
  if (window.__dshPetDebug) {
    window.__dshPetDebug.idleCycle = { EAT_AFTER_MS, GAME_AFTER_MS, CHECK_MS, EAT_ACTIONS, GAME_ACTIONS, stageForIdle, checkIdle };
  }
})();

/* ===== DFY automatic screen-talk patch (v2: 3s stable / dynamic 3s cadence) =====
 * 真正的“自动看屏 + 主动搭话”：
 *   - 每秒在本地截一张 480px 宽的快速预览，缩成 64×36 灰度指纹比较（不保存、
 *     不发网络、不调用模型）；
 *   - 普通新内容：相对上次主动搭话的基准画面有变化，并且新画面连续稳定满
 *     3 秒，才自动发起一次截图问答；3 秒内又变了就重新计时；
 *   - 游戏 / 视频 / 电影等动态画面：帧在连续变化，稳定不下来；连续变化满
 *     3 秒后进入动态陪看，每 3 秒触发一次（同时只允许一个请求在飞；如果
 *     模型回复超过 3 秒，则等回复完的下一拍立刻触发，不并行堆积请求）；
 *   - 每次触发用现有 /chat 同一条 DeepSeek Account 对话链路带全分辨率截图
 *     提问，结果写入 say 气泡，不需要打开对话框或输入任何字；
 *   - 提示带【自动看屏触发】前缀，聊天窗读取历史时隐藏它，助手回复标成
 *     “大肥鱼（主动）”，仍保留在对话记忆/上下文里，方便用户接话；
 *   - 为防止她自己的气泡（显示 10 秒）被当成“新东西”而无限自触发：
 *       动态模式有 3 秒冷却；静态新内容在上次尝试后 25 秒内不触发，且
 *       每次回复结束后再静态静默 15 秒。动态画面不受静态静默影响；
 *   - 你正在使用聊天对话框、待办/笔记面板，或正在睡觉/拖拽/菜单/冻结/
 *     第三方点播时不触发；最近 3 秒内刚点过/打过字也不会抢拍；
 *   - 右键菜单「自动看屏搭话：开/关」可一键关闭，默认开启。
 */
(() => {
  // v2 toggle (kept for the user's stored preference). The watcher is enabled
  // by default again now that capture is gated on a stationary mouse
  // (>=800 ms since the cursor last moved).
  const ENABLED_KEY = 'dfy-auto-screen-enabled-v2';
  const LAST_AT_PREFIX = 'dfy-auto-screen-last-at:';
  const CHECK_MS = 1000;
  const STABLE_MS = 3000;
  const DYNAMIC_COOLDOWN_MS = 3000;
  const STATIC_SUPPRESSION_MS = 25000;
  const AFTER_REPLY_STATIC_HOLD_MS = 15000;
  const QUIET_MS = 3000;
  const MOUSE_IDLE_REQUIRED_MS = 800;
  const CHANGE_THRESHOLD = 0.006;
  const MOTION_THRESHOLD = 0.02;
  const PROMPT_PREFIX = '【自动看屏触发】';
  const PROMPT =
    PROMPT_PREFIX +
    '这不是主人发的消息，而是你主动看了一眼当前屏幕。请按大肥鱼的口吻，根据屏幕内容主动对主人说一句自然、简短的话（不超过 30 个汉字，先给结论、不解释过程）。如果屏幕上正在放游戏、视频或电影，就点评当前这一幕或陪着一起看；如果是新出现的窗口、文字或图标，就只点出最显眼的一处。不要问“需要我帮忙吗”这类套话，不要提这条系统提示，绝对不要复述密码、密钥、Token、账号或聊天内容等隐私。';

  function enabled(sprite) {
    try {
      const v = window.localStorage && window.localStorage.getItem(ENABLED_KEY);
      return v !== '0' && v !== 'false';
    } catch {
      return true;
    }
  }
  function setEnabled(sprite, value) {
    try {
      if (window.localStorage) window.localStorage.setItem(ENABLED_KEY, value ? '1' : '0');
    } catch {}
  }
  function lastAtKey(sprite) {
    return LAST_AT_PREFIX + String(sprite && sprite.pet ? sprite.pet.id : 'main');
  }
  function readLastAt(sprite) {
    try {
      const v = Number(window.localStorage && window.localStorage.getItem(lastAtKey(sprite)));
      if (Number.isFinite(v) && v > 0 && v <= Date.now() + 60000) return v;
    } catch {}
    return 0;
  }
  function writeLastAt(sprite, at) {
    try {
      if (window.localStorage) window.localStorage.setItem(lastAtKey(sprite), String(at));
    } catch {}
  }

  /**
   * 当前快速预览 → 64×36 灰度指纹，只用于在本地判断画面是否变化。
   * 不写文件、不发网络；解码失败返回 null。
   */
  async function signatureOf(encoded) {
    try {
      const img = new Image();
      img.src = 'data:' + encoded.mediaType + ';base64,' + encoded.base64;
      if (typeof img.decode === 'function') await img.decode();
      else {
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('screen image load failed'));
        });
      }
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 36;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 64, 36);
      const data = ctx.getImageData(0, 0, 64, 36).data;
      const out = new Array(64 * 36);
      for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
        out[j] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      }
      return out;
    } catch (error) {
      console.warn('[dsh-pet] 自动看屏画面比较解码失败', error);
      return null;
    }
  }

  /** 64×36 指纹差异：至少 0.6%（14 格）的格子灰度差超过 18 才算有变化。 */
  function screenChanged(previous, next) {
    if (!previous || !next || previous.length !== next.length) return true;
    let changed = 0;
    for (let i = 0; i < next.length; i += 1) {
      if (Math.abs(previous[i] - next[i]) > 18) changed += 1;
    }
    return changed / next.length >= CHANGE_THRESHOLD;
  }

  /**
   * 动态画面判据（与“有新内容”不同）：相邻两帧至少有 2% 的格子发生
   * 明显变化才算持续运动。这样输入框里多打几个字（局部少量格子）不会
   * 被误判成游戏/视频而每 3 秒刷一次；真正全屏播放的电影/游戏会通过。
   */
  function motionChanged(previous, next) {
    if (!previous || !next || previous.length !== next.length) return false;
    let changed = 0;
    for (let i = 0; i < next.length; i += 1) {
      if (Math.abs(previous[i] - next[i]) > 18) changed += 1;
    }
    return changed / next.length >= MOTION_THRESHOLD;
  }

  function clearPending(sprite) {
    sprite._autoScreenCandidate = null;
    sprite._autoScreenCandidateSince = 0;
    sprite._autoScreenPrevSig = null;
    sprite._autoScreenDynamicSince = null;
  }

  function resetObservation(sprite) {
    sprite._autoScreenBaseline = null;
    clearPending(sprite);
  }

  async function startAutoScreenTalk(sprite, preview) {
    try {
      let encoded = preview;
      try {
        // 触发后重新取全分辨率截图给模型看文字/图标；取不到就用刚才的快速预览。
        encoded = await sprite.captureEncoded();
      } catch {}
      writeLastAt(sprite, Date.now());
      const url = BASE + '/chat?pet=' + encodeURIComponent(sprite.pet.id) + '&surface=desktop';
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text: PROMPT,
          attachment: { mediaType: encoded.mediaType, data: encoded.base64 },
        }),
        signal: AbortSignal.timeout(65000),
      });
      const body = await res.json().catch(() => null);
      if (!body || body.ok !== true) {
        console.warn('[dsh-pet] 自动看屏主动搭话失败：' + (body && body.message ? body.message : 'HTTP ' + res.status));
        return;
      }
      console.info('[dsh-pet] 自动看屏主动搭话成功 pet=' + sprite.pet.id + '，' + String(body.text || '').length + ' 字');
    } catch (error) {
      console.warn('[dsh-pet] 自动看屏异常', error);
    } finally {
      sprite._autoScreenRequestInFlight = false;
      // 回复后气泡才出现：从回复完成时起再给静态触发 15 秒静默，确保她自己的
      // 10 秒气泡不会被当成“新东西”再次触发（动态画面仍按 3 秒节奏）。
      sprite._autoScreenStaticSuppressUntil = Date.now() + AFTER_REPLY_STATIC_HOLD_MS;
    }
  }

  async function autoScreenTick(sprite) {
    if (!sprite || !sprite.ac || sprite.ac.signal.aborted) return;
    if (sprite._autoScreenCapturing) return;
    if (!enabled(sprite)) return;
    // 这些状态下不观察；清空基准，等恢复/关闭对话框后第一拍以当前画面为新基准，
    // 不把旧画面到新画面的差异误当成“刚出现的新东西”。
    if (
      sprite.frozen ||
      sprite.sleeping ||
      sprite.dragState.active ||
      sprite.dragState.dragging ||
      sprite.justDragged ||
      sprite.menuOpen ||
      sprite.menuPending ||
      sprite.throwRef !== null ||
      sprite.chatMount ||
      sprite.todoOpen ||
      sprite.noteOpen
    ) {
      resetObservation(sprite);
      return;
    }
    const now = Date.now();
    if (now - (sprite._idleLastAttention || 0) < QUIET_MS) return;
    sprite._autoScreenCapturing = true;
    try {
      // 鼠标暂停移动时才截屏：主进程每 200ms 检查光标坐标，只有距上次移动
      // 至少 800ms 才允许截屏/算指纹。鼠标一动就跳过，完全不截屏、不建流。
      if (window.petBridge && typeof window.petBridge.getPointerIdleMs === 'function') {
        let pointerIdle = null;
        try { pointerIdle = await window.petBridge.getPointerIdleMs(); } catch {}
        if (typeof pointerIdle === 'number' && pointerIdle < MOUSE_IDLE_REQUIRED_MS) return;
      }
      const preview = await sprite.captureEncoded(true);
      if (sprite.ac.signal.aborted) return;
      const sig = await signatureOf(preview);
      if (!sig) {
        clearPending(sprite);
        return;
      }
      if (sprite._autoScreenBaseline === null) {
        sprite._autoScreenBaseline = sig;
        clearPending(sprite);
        sprite._autoScreenPrevSig = sig;
        return;
      }
      if (!screenChanged(sprite._autoScreenBaseline, sig)) {
        // 回到上次主动搭话时的画面：清掉候选和动态计时。
        clearPending(sprite);
        sprite._autoScreenPrevSig = sig;
        return;
      }
      const previous = sprite._autoScreenPrevSig;
      if (previous && motionChanged(previous, sig)) {
        if (sprite._autoScreenDynamicSince === null) sprite._autoScreenDynamicSince = now;
      } else {
        sprite._autoScreenDynamicSince = null;
      }
      sprite._autoScreenPrevSig = sig;

      if (sprite._autoScreenCandidate && !screenChanged(sprite._autoScreenCandidate, sig)) {
        // 与上一候选相同：稳定计时继续。
      } else {
        sprite._autoScreenCandidate = sig;
        sprite._autoScreenCandidateSince = now;
      }

      if (sprite._autoScreenRequestInFlight) return;
      const sinceAttempt = now - readLastAt(sprite);
      const dynamicReady =
        sprite._autoScreenDynamicSince !== null &&
        now - sprite._autoScreenDynamicSince >= STABLE_MS &&
        sinceAttempt >= DYNAMIC_COOLDOWN_MS;
      const staticReady =
        sprite._autoScreenCandidate !== null &&
        now - sprite._autoScreenCandidateSince >= STABLE_MS &&
        sinceAttempt >= STATIC_SUPPRESSION_MS &&
        now >= (sprite._autoScreenStaticSuppressUntil || 0);
      if (!dynamicReady && !staticReady) return;

      const wasDynamic = dynamicReady;
      // 立刻消费这次触发并开请求；请求期间仍继续每秒观察（不等回复，避免
      // 模型 3–6 秒的耗时把动态画面的节拍拉长到 6–12 秒）。
      writeLastAt(sprite, now);
      sprite._autoScreenBaseline = sig;
      sprite._autoScreenPrevSig = sig;
      sprite._autoScreenCandidate = null;
      sprite._autoScreenCandidateSince = 0;
      sprite._autoScreenDynamicSince = wasDynamic ? now : null;
      sprite._autoScreenRequestInFlight = true;
      console.info(
        '[dsh-pet] 自动看屏触发：' +
          (wasDynamic ? '动态画面（视频/游戏）3 秒节拍' : '新画面稳定 3 秒') +
          ' pet=' +
          sprite.pet.id,
      );
      void startAutoScreenTalk(sprite, preview);
    } catch (error) {
      console.warn('[dsh-pet] 自动看屏异常', error);
    } finally {
      sprite._autoScreenCapturing = false;
    }
  }

  function toggleAutoScreen(sprite) {
    const next = !enabled(sprite);
    setEnabled(sprite, next);
    resetObservation(sprite);
    sprite._autoScreenDynamicSince = null;
    sprite._autoScreenRequestInFlight = false;
    sprite._autoScreenStaticSuppressUntil = 0;
    if (next) writeLastAt(sprite, 0); // 重新打开后不用等上一轮的冷却
    if (typeof sprite.showWhisper === 'function') {
      sprite.showWhisper('自动看屏搭话已' + (next ? '开启' : '关闭'), undefined, undefined, 5000, false);
    }
  }

  function initAutoScreenCycle(sprite) {
    if (!sprite || sprite._autoScreenInit) return;
    sprite._autoScreenInit = true;
    sprite._autoScreenCapturing = false;
    sprite._autoScreenRequestInFlight = false;
    sprite._autoScreenBaseline = null;
    sprite._autoScreenPrevSig = null;
    sprite._autoScreenCandidate = null;
    sprite._autoScreenCandidateSince = 0;
    sprite._autoScreenDynamicSince = null;
    sprite._autoScreenStaticSuppressUntil = 0;
    sprite._autoScreenTimer = window.setInterval(() => void autoScreenTick(sprite), CHECK_MS);
  }

  const basePlayIdle = PetSprite.prototype.playIdle;
  PetSprite.prototype.playIdle = function patchedPlayIdleAutoScreen() {
    initAutoScreenCycle(this);
    return basePlayIdle.apply(this, arguments);
  };
  const baseDispose = PetSprite.prototype.dispose;
  PetSprite.prototype.dispose = function patchedDisposeAutoScreen() {
    if (this._autoScreenTimer !== null && this._autoScreenTimer !== undefined) {
      window.clearInterval(this._autoScreenTimer);
      this._autoScreenTimer = null;
    }
    this._autoScreenInit = false;
    return baseDispose.apply(this, arguments);
  };
  PetSprite.prototype.autoScreenEnabled = function autoScreenEnabled() {
    return enabled(this);
  };
  PetSprite.prototype.toggleAutoScreen = function autoScreenToggle() {
    toggleAutoScreen(this);
  };

  if (window.__dshPetDebug) {
    window.__dshPetDebug.autoScreen = {
      CHECK_MS,
      STABLE_MS,
      DYNAMIC_COOLDOWN_MS,
      STATIC_SUPPRESSION_MS,
      AFTER_REPLY_STATIC_HOLD_MS,
      QUIET_MS,
      MOUSE_IDLE_REQUIRED_MS,
      CHANGE_THRESHOLD,
      MOTION_THRESHOLD,
      PROMPT_PREFIX,
      enabled,
      autoScreenTick,
      screenChanged,
      motionChanged,
      toggleAutoScreen,
    };
  }
})();


/* ===== DFY clock + weather patch =====
 * 本机报时与天气提醒：
 *   - 每半小时（:00 / :30）弹一次时间气泡，例如“现在是 23:30。”；
 *   - 每天早上 08:00、中午 12:00、晚上 20:00 各主动报一次天气（启动晚了
 *     但在该小时前 30 分钟内也会补报；同一日期+时段用 localStorage 去重）；
 *   - 天气数据经桌面助手主进程 IPC 获取：uapis.cn 当前天气 + 官方气象预警，
 *     Open-Meteo 未来 24h 逐小时降水/降雪/阵风/气温 + 今明后三天高低温；
 *   - 有新官方预警（标题/发布时间变化）立即气泡提醒；另按阈值推导提醒：
 *     暴雨/雷雨/大风/道路结冰风险/高温/严寒/未来 2 天较今天升温或降温 ≥5℃；
 *   - 天气每 10 分钟最多查一次，警报同一 key 只提醒一次（保存在 localStorage）；
 *   - 报时/天气与“自动看屏”相互独立：本地时间气泡不调用模型、不耗 token；
 *     天气数据也只在需要时联网（无模型的固定文案播报）。
 */
(() => {
  const TICK_MS = 5000;
  const WEATHER_CACHE_MS = 10 * 60 * 1000;
  const ALERT_CHECK_MS = 10 * 60 * 1000;
  const REPORT_WINDOW_MIN = 30;
  const REPORT_HOURS = { 8: 'morning', 12: 'noon', 20: 'evening' };
  const REPORT_KEY_PREFIX = 'dfy-weather-reported:';
  const SEEN_KEY = 'dfy-weather-seen-alerts';
  const GREETINGS = { morning: '早上好', noon: '中午好', evening: '晚上好' };
  const memReports = new Set();
  const memSeen = new Set();

  function pad2(n) { return String(n).padStart(2, '0'); }
  function fmtTime(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function fmtNum(n) { const v = Number(n); return Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '—'; }
  function reportKey(date, kind) { return REPORT_KEY_PREFIX + date + ':' + kind; }
  function alreadyReported(date, kind) {
    const key = reportKey(date, kind);
    if (memReports.has(key)) return true;
    try {
      if (window.localStorage.getItem(key) === '1') {
        memReports.add(key);
        return true;
      }
    } catch {}
    return false;
  }
  function markReported(date, kind) {
    const key = reportKey(date, kind);
    memReports.add(key);
    try { window.localStorage.setItem(key, '1'); } catch {}
  }
  function readSeen() {
    const out = [];
    const add = (key) => { if (typeof key === 'string' && key !== '' && !out.includes(key)) out.push(key); };
    try {
      const a = JSON.parse(window.localStorage.getItem(SEEN_KEY) || '[]');
      if (Array.isArray(a)) for (const key of a) add(key);
    } catch {}
    for (const key of memSeen) add(key);
    return out;
  }
  function writeSeen(keys) {
    for (const key of keys) if (typeof key === 'string' && key !== '') memSeen.add(key);
    try { window.localStorage.setItem(SEEN_KEY, JSON.stringify(keys.slice(-300))); } catch {}
  }
  function weatherSlotAt(d) {
    if (d.getMinutes() >= REPORT_WINDOW_MIN) return null;
    return REPORT_HOURS[d.getHours()] || null;
  }
  function say(sprite, text) {
    if (typeof sprite.showWhisper === 'function') {
      const duration = Math.min(30000, Math.max(10000, Math.round(String(text).length * 180)));
      sprite.showWhisper(text, undefined, undefined, duration, false);
    } else {
      console.info('[dsh-pet] ' + text);
    }
  }

  async function getWeatherBrief(sprite, maxAgeMs = WEATHER_CACHE_MS) {
    const nowMs = Date.now();
    const age = nowMs - (sprite._twBriefAt || 0);
    if (sprite._twBrief) {
      const ttl = sprite._twBrief.ok ? maxAgeMs : 60000;
      if (age < ttl) return sprite._twBrief;
    }
    if (sprite._twWeatherPromise) return sprite._twWeatherPromise;
    const bridge = window.petBridge;
    if (!bridge || typeof bridge.getWeatherBrief !== 'function') {
      return { ok: false, error: '当前桌面助手不支持天气接口' };
    }
    sprite._twWeatherPromise = (async () => {
      let res;
      try { res = await bridge.getWeatherBrief(); }
      catch (e) { res = { ok: false, error: String(e && e.message ? e.message : e) }; }
      if (!res || typeof res !== 'object') res = { ok: false, error: '天气接口返回无效' };
      sprite._twBrief = res;
      sprite._twBriefAt = Date.now();
      return res;
    })().finally(() => { sprite._twWeatherPromise = null; });
    return sprite._twWeatherPromise;
  }

  function adviceFor(text) {
    if (/结冰/.test(text)) return '路面可能结冰，出门慢行、注意防滑。';
    if (/暴雨|大暴雨|特大暴雨/.test(text)) return '注意强降雨和路面积水。';
    if (/雷电|雷雨|雷暴/.test(text)) return '注意防雷避雨。';
    if (/大风/.test(text)) return '注意防风，远离高空坠物。';
    if (/寒潮|降温/.test(text)) return '注意添衣保暖。';
    if (/高温/.test(text)) return '注意防暑降温。';
    if (/大雾|雾霾|霾/.test(text)) return '能见度较低，出行注意安全。';
    if (/雪/.test(text)) return '路面湿滑，注意保暖和出行安全。';
    return '出门注意安全。';
  }

  /** New official alerts + threshold-derived risks since the last check; marks them seen. */
  function takeNewAlerts(sprite, brief, date) {
    const seen = readSeen();
    const set = new Set(seen);
    const fresh = [];
    const added = [];
    for (const a of brief.alerts || []) {
      const key = 'official:' + (a.title || '') + ':' + (a.publishTime || '');
      if (set.has(key)) continue;
      set.add(key); added.push(key); fresh.push({ kind: 'official', title: a.title || '气象预警', type: a.type || '' });
    }
    for (const r of brief.risks || []) {
      const key = 'risk:' + r.code + ':' + date + ':' + r.level;
      if (set.has(key)) continue;
      set.add(key); added.push(key); fresh.push({ kind: 'risk', code: r.code, level: r.level, title: r.title, detail: r.detail });
    }
    if (added.length) writeSeen([...seen, ...added]);
    return fresh;
  }

  function buildAlertMessage(items) {
    const official = items.filter((i) => i.kind === 'official');
    const risks = items.filter((i) => i.kind === 'risk');
    const lines = [];
    if (official.length) {
      const titles = [];
      for (const a of official) if (a.title && !titles.includes(a.title)) titles.push(a.title);
      lines.push('⚠️ 气象预警：' + titles.join('、') + '。' + adviceFor(official.map((a) => a.title + ' ' + (a.type || '')).join(' ')));
    }
    for (const r of risks.slice(0, 3)) lines.push('⚠️ ' + r.title + '：' + r.detail);
    return lines.join('\n');
  }

  function buildScheduledReport(kind, brief, now, includeClock) {
    const c = brief.current || {};
    const f = brief.forecast || {};
    const city = (brief.location && brief.location.city) || '';
    const parts = [];
    if (includeClock) parts.push('现在是 ' + fmtTime(now) + '。');
    parts.push((GREETINGS[kind] || '你好') + '～');
    let line = city + '现在' + (c.summary || '天气未知');
    if (c.temperatureC !== null && c.temperatureC !== undefined) line += '，气温 ' + fmtNum(c.temperatureC) + '℃';
    if (c.apparentC !== null && c.apparentC !== undefined) line += '，体感 ' + fmtNum(c.apparentC) + '℃';
    if (c.humidityPercent !== null && c.humidityPercent !== undefined) line += '，湿度 ' + Math.round(c.humidityPercent) + '%';
    if (c.windDirection || c.windPower) {
      line += '，' + (c.windDirection || '') + (c.windPower ? c.windPower + '级' : '');
    }
    line += '。';
    parts.push(line);
    if (f.todayLow !== null && f.todayLow !== undefined && f.todayHigh !== null && f.todayHigh !== undefined) {
      let tline = '今天 ' + fmtNum(f.todayLow) + '～' + fmtNum(f.todayHigh) + '℃';
      if (f.tomorrowLow !== null && f.tomorrowLow !== undefined && f.tomorrowHigh !== null && f.tomorrowHigh !== undefined) {
        tline += '，明天 ' + fmtNum(f.tomorrowLow) + '～' + fmtNum(f.tomorrowHigh) + '℃';
      }
      parts.push(tline + '。');
    }
    const titles = [];
    for (const a of brief.alerts || []) if (a && a.title && !titles.includes(a.title)) titles.push(a.title);
    if (titles.length) {
      parts.push('当前气象预警：' + titles.slice(0, 3).join('、') + (titles.length > 3 ? ' 等' : '') + '，' + adviceFor(titles.join(' ')));
    }
    const riskTexts = [];
    for (const r of brief.risks || []) if (r && r.detail) riskTexts.push(r.detail);
    if (riskTexts.length) parts.push(riskTexts.slice(0, 2).join(' '));
    return parts.join('');
  }

  async function twTick(sprite) {
    if (!sprite || !sprite.ac || sprite.ac.signal.aborted || sprite._twBusy) return;
    sprite._twBusy = true;
    try {
      const now = new Date();
      const slot = Math.floor(now.getTime() / 1800000);
      const date = dateKey(now);
      const clockDue = slot !== sprite._twClockSlot;
      const kind = weatherSlotAt(now);
      let reportShown = false;
      let weatherAttempted = false;

      if (kind && !alreadyReported(date, kind)) {
        weatherAttempted = true;
        const brief = await getWeatherBrief(sprite, 5 * 60 * 1000);
        if (brief && brief.ok) {
          takeNewAlerts(sprite, brief, date);
          const text = buildScheduledReport(kind, brief, now, clockDue);
          say(sprite, text);
          markReported(date, kind);
          sprite._twClockSlot = slot;
          reportShown = true;
        }
      }

      if (clockDue && !reportShown) {
        say(sprite, '现在是 ' + fmtTime(now) + '。');
        sprite._twClockSlot = slot;
      }

      if (reportShown) {
        sprite._twAlertCheckedAt = now.getTime();
      } else if (weatherAttempted) {
        if (!sprite._twAlertCheckedAt || now.getTime() - sprite._twAlertCheckedAt >= ALERT_CHECK_MS) {
          sprite._twAlertCheckedAt = now.getTime();
        }
      } else if (now.getTime() - (sprite._twAlertCheckedAt || 0) >= ALERT_CHECK_MS) {
        sprite._twAlertCheckedAt = now.getTime();
        const brief = await getWeatherBrief(sprite, ALERT_CHECK_MS);
        if (brief && brief.ok) {
          const fresh = takeNewAlerts(sprite, brief, date);
          if (fresh.length) say(sprite, buildAlertMessage(fresh));
        }
      }
    } catch (error) {
      console.warn('[dsh-pet] 报时/天气任务异常', error);
    } finally {
      sprite._twBusy = false;
    }
  }

  function initTimeWeather(sprite) {
    if (!sprite || sprite._twInit) return;
    sprite._twInit = true;
    sprite._twBusy = false;
    sprite._twClockSlot = Math.floor(Date.now() / 1800000);
    sprite._twAlertCheckedAt = 0;
    sprite._twBrief = null;
    sprite._twBriefAt = 0;
    sprite._twWeatherPromise = null;
    sprite._twTimer = window.setInterval(() => void twTick(sprite), TICK_MS);
    window.setTimeout(() => void twTick(sprite), 1200);
  }

  const basePlayIdle = PetSprite.prototype.playIdle;
  PetSprite.prototype.playIdle = function patchedPlayIdleTimeWeather() {
    initTimeWeather(this);
    return basePlayIdle.apply(this, arguments);
  };
  const baseDispose = PetSprite.prototype.dispose;
  PetSprite.prototype.dispose = function patchedDisposeTimeWeather() {
    if (this._twTimer !== null && this._twTimer !== undefined) {
      window.clearInterval(this._twTimer);
      this._twTimer = null;
    }
    this._twInit = false;
    return baseDispose.apply(this, arguments);
  };

  if (window.__dshPetDebug) {
    window.__dshPetDebug.timeWeather = {
      TICK_MS, WEATHER_CACHE_MS, ALERT_CHECK_MS, REPORT_WINDOW_MIN, REPORT_HOURS,
      twTick, weatherSlotAt, buildScheduledReport, buildAlertMessage, takeNewAlerts, getWeatherBrief,
    };
  }
})();
