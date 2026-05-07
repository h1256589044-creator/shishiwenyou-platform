/**
 * live2d-engine.js — 自建分层 Live2D 渲染器
 * Canvas 2D 多层绘制 + 仿射变形 + 弹簧物理
 * IIFE，暴露 Live2dEngine 全局对象
 */
const Live2dEngine = (() => {
  let canvas, ctx;
  let layers = [];           // 已加载的图层 [{name, img, anchor, z, physics, paramBindings}]
  let params = {};           // 当前参数值
  let targetParams = {};     // 目标参数值（lerp 目标）
  let physicsStates = [];    // 弹簧物理状态 [{layerName, x, vx, y, vy}]
  let config = null;         // live2d_data 配置
  let animId = null;         // RAF ID
  let lastTime = 0;          // 上一帧时间(ms)
  let isRunning = false;

  // 眨眼状态机
  let blink = {
    state: 'open',           // open | closing | closed | opening
    timer: 0,                // 距离下次眨眼倒计时(ms)
    progress: 0              // 当前阶段进度 0-1
  };

  // 动作播放状态
  let motion = {
    active: null,            // 当前动作名
    startTime: 0,            // 动作开始时间(ms)
    keyframes: [],           // 关键帧序列
    duration: 0,
    loop: false
  };

  // 表情状态
  let currentExpression = 'neutral';

  // ===== 公开方法 =====

  /**
   * 初始化引擎
   * @param {HTMLCanvasElement} canvasEl
   * @param {Object} live2dConfig - live2d_data JSON
   * @returns {Promise<void>}
   */
  async function init(canvasEl, live2dConfig) {
    destroy();

    canvas = canvasEl;
    ctx = canvas.getContext('2d');
    config = live2dConfig;
    layers = [];
    physicsStates = [];
    currentExpression = 'neutral';
    isRunning = true;

    // 设置画布尺寸
    canvas.width = config.canvasWidth || 500;
    canvas.height = config.canvasHeight || 700;

    // 初始化参数
    _initParams();

    // 加载图层图片
    await _loadLayers();

    // 初始化物理状态
    _initPhysics();

    // 重置眨眼
    blink = {
      state: 'open',
      timer: 2000 + Math.random() * 3000,
      progress: 0
    };

    // 重置动作
    motion = { active: null, startTime: 0, keyframes: [], duration: 0, loop: false };

    // 启动动画循环
    lastTime = performance.now();
    animId = requestAnimationFrame(_loop);
  }

  /**
   * 设置参数（平滑过渡到目标值）
   */
  function setParam(name, value) {
    if (!(name in targetParams)) return;
    targetParams[name] = value;
  }

  /**
   * 立即设置参数（无过渡）
   */
  function setParamImmediate(name, value) {
    if (!(name in params)) return;
    params[name] = value;
    targetParams[name] = value;
  }

  /**
   * 播放预设动作
   */
  function playMotion(motionName) {
    const preset = Live2dPresets?.motions?.[motionName];
    if (!preset || preset.keyframes.length === 0) return;

    motion.active = motionName;
    motion.startTime = performance.now();
    motion.keyframes = preset.keyframes;
    motion.duration = preset.duration;
    motion.loop = preset.loop || false;
  }

  /**
   * 切换表情（平滑过渡参数到目标值）
   */
  function setExpression(exprName) {
    const expr = config.expressions?.[exprName];
    if (!expr) return;
    currentExpression = exprName;
    for (const [paramName, value] of Object.entries(expr)) {
      setParam(paramName, value);
    }
  }

  /**
   * 获取当前所有参数
   */
  function getParams() {
    return { ...params };
  }

  /**
   * 获取可用表情列表
   */
  function getExpressions() {
    return config.expressions ? Object.keys(config.expressions) : [];
  }

  /**
   * 获取可用动作列表
   */
  function getMotions() {
    return config.motionMap ? Object.keys(config.motionMap) : [];
  }

  /**
   * 停止并释放资源
   */
  function destroy() {
    isRunning = false;
    if (animId) {
      cancelAnimationFrame(animId);
      animId = null;
    }
    layers = [];
    physicsStates = [];
    if (ctx && canvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  // ===== 内部方法 =====

  function _initParams() {
    const defaults = {
      ParamBreath: 0,
      ParamEyeLOpen: 1,
      ParamEyeROpen: 1,
      ParamMouthOpenY: 1,
      ParamAngleX: 0,
      ParamAngleY: 0,
      ParamBodyAngleX: 0,
      ParamBodyAngleY: 0
    };

    params = {};
    targetParams = {};
    for (const [k, v] of Object.entries(defaults)) {
      params[k] = v;
      targetParams[k] = v;
    }

    // 从配置的参数绑定初始化自定义参数
    if (config.paramBindings) {
      for (const [name, binding] of Object.entries(config.paramBindings)) {
        if (!(name in params)) {
          const range = binding.range || [0, 1];
          const mid = (range[0] + range[1]) / 2;
          params[name] = mid;
          targetParams[name] = mid;
        }
      }
    }
  }

  async function _loadLayers() {
    if (!config.layers || config.layers.length === 0) return;

    const loaded = await Promise.all(
      config.layers.map(layer => {
        return new Promise((resolve, reject) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => resolve({
            name: layer.name,
            img,
            anchor: layer.anchor || [0.5, 0.5],
            z: layer.z || 0,
            physics: layer.physics || null,
            variants: layer.variants || null
          });
          img.onerror = () => {
            // 图片加载失败不阻塞，用一个占位标记
            resolve({
              name: layer.name,
              img: null,
              anchor: layer.anchor || [0.5, 0.5],
              z: layer.z || 0,
              physics: layer.physics || null,
              variants: layer.variants || null,
              _error: true
            });
          };
          img.src = layer.path;
        });
      })
    );

    // 按 z 排序
    layers = loaded.sort((a, b) => a.z - b.z);
  }

  function _initPhysics() {
    physicsStates = [];
    for (const layer of layers) {
      if (layer.physics === 'spring') {
        physicsStates.push({
          layerName: layer.name,
          x: 0, vx: 0,
          y: 0, vy: 0
        });
      }
    }
  }

  // ===== 动画循环 =====

  function _loop(now) {
    if (!isRunning) return;

    const dt = Math.min((now - lastTime) / 1000, 0.1); // 秒，上限100ms防跳帧
    lastTime = now;

    _updateBreathing(dt);
    _updateBlinking(dt);
    _updatePhysics(dt);
    _updateMotion(now);
    _lerpParams(dt);
    _render();

    animId = requestAnimationFrame(_loop);
  }

  // ===== 呼吸 =====

  function _updateBreathing(dt) {
    const preset = Live2dPresets?.breathing || { frequency: 0.8, amplitude: 3 };
    const strength = config.ambientStrength || 0.6;
    const val = Math.sin(performance.now() * 0.001 * preset.frequency) * preset.amplitude * strength;
    params.ParamBreath = val;
  }

  // ===== 眨眼 =====

  function _updateBlinking(dt) {
    const preset = Live2dPresets?.blinking || {
      minInterval: 2000, maxInterval: 5000,
      closeDuration: 100, openDuration: 100, closedHold: 50
    };

    const dtMs = dt * 1000;

    if (blink.state === 'open') {
      blink.timer -= dtMs;
      if (blink.timer <= 0) {
        blink.state = 'closing';
        blink.progress = 0;
      }
    } else if (blink.state === 'closing') {
      blink.progress += dtMs / preset.closeDuration;
      if (blink.progress >= 1) {
        blink.progress = 0;
        blink.state = 'closed';
      }
      const eyeVal = 1 - Math.min(blink.progress, 1);
      params.ParamEyeLOpen = eyeVal;
      params.ParamEyeROpen = eyeVal;
    } else if (blink.state === 'closed') {
      blink.progress += dtMs / preset.closedHold;
      if (blink.progress >= 1) {
        blink.progress = 0;
        blink.state = 'opening';
      }
      params.ParamEyeLOpen = 0;
      params.ParamEyeROpen = 0;
    } else if (blink.state === 'opening') {
      blink.progress += dtMs / preset.openDuration;
      if (blink.progress >= 1) {
        blink.progress = 0;
        blink.state = 'open';
        blink.timer = preset.minInterval + Math.random() * (preset.maxInterval - preset.minInterval);
      }
      params.ParamEyeLOpen = Math.min(blink.progress, 1);
      params.ParamEyeROpen = Math.min(blink.progress, 1);
    }
  }

  // ===== 弹簧物理 =====

  function _updatePhysics(dt) {
    const stiffness = 80;
    const damping = 8;

    for (const ps of physicsStates) {
      // 弹簧力 F = -k * x，阻尼力 = -d * v
      const ax = -stiffness * ps.x - damping * ps.vx;
      const ay = -stiffness * ps.y - damping * ps.vy;

      // 头部角度变化对头发的驱动力
      const headForce = params.ParamAngleX * 0.3;
      const headForceY = params.ParamAngleY * 0.3;

      // 半隐式欧拉积分
      ps.vx += (ax + headForce) * dt;
      ps.vy += (ay + headForceY) * dt;
      ps.x += ps.vx * dt;
      ps.y += ps.vy * dt;
    }
  }

  // ===== 动作播放 =====

  function _updateMotion(now) {
    if (!motion.active || motion.keyframes.length === 0) return;

    const elapsed = now - motion.startTime;

    if (elapsed >= motion.duration) {
      if (motion.loop) {
        motion.startTime = now;
        return;
      } else {
        // 动作结束，回到最后关键帧然后清零
        const lastKf = motion.keyframes[motion.keyframes.length - 1];
        if (lastKf) _applyKeyframe(lastKf);
        motion.active = null;
        motion.keyframes = [];
        // 恢复表情的目标参数（表情参数覆盖动作参数）
        _restoreExpressionTargets();
        return;
      }
    }

    // 找到当前时间所在的关键帧区间并插值
    const kfs = motion.keyframes;
    let from = kfs[0], to = kfs[kfs.length - 1];

    for (let i = 0; i < kfs.length - 1; i++) {
      if (elapsed >= kfs[i].t && elapsed < kfs[i + 1].t) {
        from = kfs[i];
        to = kfs[i + 1];
        break;
      }
    }

    const segStart = from.t;
    const segEnd = to.t;
    const segDuration = segEnd - segStart;
    if (segDuration <= 0) { _applyKeyframe(from); return; }

    const t = Math.max(0, Math.min(1, (elapsed - segStart) / segDuration));
    // ease-in-out
    const eased = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;

    for (const paramName of Object.keys(from.params)) {
      const fromVal = from.params[paramName] ?? params[paramName];
      const toVal = to.params[paramName] ?? fromVal;
      targetParams[paramName] = fromVal + (toVal - fromVal) * eased;
    }
  }

  function _applyKeyframe(kf) {
    if (!kf || !kf.params) return;
    for (const [name, val] of Object.entries(kf.params)) {
      targetParams[name] = val;
    }
  }

  function _restoreExpressionTargets() {
    const expr = config.expressions?.[currentExpression];
    if (!expr) return;
    for (const [paramName, value] of Object.entries(expr)) {
      targetParams[paramName] = value;
    }
  }

  // ===== 参数插值（平滑过渡） =====

  function _lerpParams(dt) {
    const speed = 12; // lerp 速度
    for (const key of Object.keys(targetParams)) {
      if (key === 'ParamBreath' || key === 'ParamEyeLOpen' || key === 'ParamEyeROpen') {
        // 呼吸和眨眼不由 lerp 控制，直接跟随（它们在各自的 update 中直接设置）
        continue;
      }
      // 动作正在播放中的参数也不 lerp（由动作关键帧直接控制）
      if (motion.active && motion.keyframes.some(kf => key in (kf.params || {}))) {
        continue;
      }
      const diff = targetParams[key] - params[key];
      if (Math.abs(diff) < 0.001) {
        params[key] = targetParams[key];
      } else {
        params[key] += diff * Math.min(speed * dt, 1);
      }
    }
  }

  // ===== 渲染 =====

  function _render() {
    if (!ctx || !canvas) return;
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    for (const layer of layers) {
      if (!layer.img || layer._error) continue;

      // 获取该图层关联的参数绑定
      const bindings = _getLayerBindings(layer.name);

      ctx.save();

      // 计算锚点在画布上的像素位置
      const anchorX = layer.anchor[0] * w;
      const anchorY = layer.anchor[1] * h;

      // 移动到锚点
      ctx.translate(anchorX, anchorY);

      // 应用物理偏移
      const phys = physicsStates.find(p => p.layerName === layer.name);
      const physX = phys ? phys.x : 0;
      const physY = phys ? phys.y : 0;

      // 按绑定顺序应用变换
      for (const [paramName, binding] of Object.entries(bindings)) {
        const rawVal = params[paramName] ?? 0;

        switch (binding.transform) {
          case 'scaleX': {
            const val = _mapRange(rawVal, binding.range || [0.5, 1.5]);
            ctx.translate(physX, physY);
            ctx.scale(val, 1);
            ctx.translate(-physX, -physY);
            break;
          }
          case 'scaleY': {
            const val = _mapRange(rawVal, binding.range || [0.5, 1.5]);
            ctx.translate(physX, physY);
            ctx.scale(1, val);
            ctx.translate(-physX, -physY);
            break;
          }
          case 'rotate': {
            const deg = _mapRange(rawVal, binding.range || [-15, 15]);
            ctx.rotate(deg * Math.PI / 180);
            break;
          }
          case 'rotateY': {
            // 伪3D Y旋转：斜切+水平缩放
            const deg = _mapRange(rawVal, binding.range || [-20, 20]);
            const rad = deg * Math.PI / 180;
            ctx.transform(Math.cos(rad), 0, Math.sin(rad) * 0.3, 1, 0, 0);
            break;
          }
          case 'translateX': {
            const px = _mapRange(rawVal, binding.range || [-10, 10]);
            ctx.translate(px, 0);
            break;
          }
          case 'translateY': {
            const px = _mapRange(rawVal, binding.range || [-10, 10]);
            ctx.translate(0, px);
            break;
          }
        }
      }

      // 绘制图片：锚点在变换原点，图片中心对齐锚点
      const imgW = layer.img.naturalWidth;
      const imgH = layer.img.naturalHeight;

      // 计算绘制偏移（图片以锚点为原点，即锚点对齐自身的anchor比例）
      const drawX = -imgW * layer.anchor[0];
      const drawY = -imgH * layer.anchor[1];

      ctx.drawImage(layer.img, drawX + physX, drawY + physY, imgW, imgH);

      ctx.restore();
    }
  }

  /**
   * 获取影响指定图层的所有参数绑定
   */
  function _getLayerBindings(layerName) {
    const result = {};
    if (!config.paramBindings) return result;
    for (const [paramName, binding] of Object.entries(config.paramBindings)) {
      if (binding.layer === layerName) {
        result[paramName] = binding;
      }
    }
    return result;
  }

  /**
   * 将参数值从原始范围映射到目标范围
   */
  function _mapRange(rawVal, range) {
    return range[0] + rawVal * (range[1] - range[0]);
  }

  return {
    init,
    setParam,
    setParamImmediate,
    playMotion,
    setExpression,
    getParams,
    getExpressions,
    getMotions,
    destroy
  };
})();
