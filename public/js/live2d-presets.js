/**
 * live2d-presets.js — Live2D 预设数据模块
 * 呼吸/眨眼参数、预设动作、表情模板、默认配置生成
 */
const Live2dPresets = (() => {

  // ===== 呼吸预设 =====
  const breathing = {
    frequency: 0.8,       // 每秒呼吸周期数（~5秒一个完整周期 = 0.2Hz，值为sin(时间*0.8)）
    amplitude: 3,          // 位移幅度（像素），也影响缩放幅度
    paramName: 'ParamBreath'
  };

  // ===== 眨眼预设 =====
  const blinking = {
    minInterval: 2000,     // 最小眨眼间隔 (ms)
    maxInterval: 5000,     // 最大眨眼间隔 (ms)
    closeDuration: 100,    // 闭眼持续 (ms)
    openDuration: 100,     // 睁眼持续 (ms)
    closedHold: 50         // 完全闭合保持 (ms)
  };

  // ===== 预设表情（参数驱动） =====
  const expressions = {
    neutral: {
      ParamEyeLOpen: 1,
      ParamEyeROpen: 1,
      ParamMouthOpenY: 1,
      ParamAngleX: 0
    },
    joy: {
      ParamEyeLOpen: 1.15,
      ParamEyeROpen: 1.15,
      ParamMouthOpenY: 1.3,
      ParamAngleX: -3
    },
    sad: {
      ParamEyeLOpen: 0.7,
      ParamEyeROpen: 0.7,
      ParamMouthOpenY: 0.7,
      ParamAngleX: 8
    },
    angry: {
      ParamEyeLOpen: 0.85,
      ParamEyeROpen: 0.85,
      ParamMouthOpenY: 0.6,
      ParamAngleX: -5
    },
    surprised: {
      ParamEyeLOpen: 1.3,
      ParamEyeROpen: 1.3,
      ParamMouthOpenY: 1.5,
      ParamAngleX: 2
    }
  };

  // ===== 预设动作（关键帧序列） =====
  const motions = {
    idle: {
      duration: 0,
      loop: true,
      keyframes: []
    },
    nod: {
      duration: 600,
      loop: false,
      keyframes: [
        { t: 0,    params: { ParamAngleX: 0, ParamBodyAngleX: 0 } },
        { t: 150,  params: { ParamAngleX: -12, ParamBodyAngleX: -2 } },
        { t: 300,  params: { ParamAngleX: -15, ParamBodyAngleX: -3 } },
        { t: 400,  params: { ParamAngleX: 5, ParamBodyAngleX: 1 } },
        { t: 500,  params: { ParamAngleX: 3, ParamBodyAngleX: 0 } },
        { t: 600,  params: { ParamAngleX: 0, ParamBodyAngleX: 0 } }
      ]
    },
    shake_head: {
      duration: 500,
      loop: false,
      keyframes: [
        { t: 0,    params: { ParamAngleY: 0 } },
        { t: 80,   params: { ParamAngleY: 12 } },
        { t: 200,  params: { ParamAngleY: -12 } },
        { t: 320,  params: { ParamAngleY: 10 } },
        { t: 420,  params: { ParamAngleY: -8 } },
        { t: 500,  params: { ParamAngleY: 0 } }
      ]
    },
    tilt_head: {
      duration: 400,
      loop: false,
      keyframes: [
        { t: 0,    params: { ParamAngleY: 0, ParamAngleX: 0 } },
        { t: 150,  params: { ParamAngleY: 10, ParamAngleX: -5 } },
        { t: 300,  params: { ParamAngleY: 12, ParamAngleX: -8 } },
        { t: 400,  params: { ParamAngleY: 0, ParamAngleX: 0 } }
      ]
    },
    bounce: {
      duration: 500,
      loop: false,
      keyframes: [
        { t: 0,    params: { ParamBodyAngleX: 0 } },
        { t: 100,  params: { ParamBodyAngleX: -5 } },
        { t: 200,  params: { ParamBodyAngleX: 5 } },
        { t: 350,  params: { ParamBodyAngleX: -3 } },
        { t: 500,  params: { ParamBodyAngleX: 0 } }
      ]
    }
  };

  // ===== 生成仅含单立绘的默认 live2d_data =====
  // 用于 Phase C1 尚无拆分图层时，至少可以预览呼吸效果
  function generateSimpleConfig(portraitPath, expressions) {
    const layers = [
      { name: 'body', path: portraitPath, anchor: [0.5, 1.0], z: 0 }
    ];

    const paramBindings = {
      ParamBreath: { layer: 'body', transform: 'scaleY', range: [1.0, 1.015] },
      ParamBodyAngleX: { layer: 'body', transform: 'rotate', range: [-3, 3] }
    };

    // 如果有表情图片，添加为 eye/mouth 层
    const exprLayers = {};
    if (expressions && typeof expressions === 'object') {
      const exprKeys = Object.keys(expressions);
      if (exprKeys.length > 0) {
        // 使用第一个表情作为 eye 层(变体方式)
        exprLayers.neutral = {};
        for (const k of exprKeys) {
          exprLayers.neutral[k] = expressions[k];
        }
      }
    }

    return {
      format: 'layered',
      version: 1,
      layers,
      paramBindings,
      expressions: {
        neutral: { ParamBreath: 0, ParamEyeLOpen: 1, ParamEyeROpen: 1, ParamMouthOpenY: 1 }
      },
      emotionMap: { neutral: 0 },
      motionMap: { idle: 0, nod: 1, shake_head: 2, tilt_head: 3, bounce: 4 },
      ambientStrength: 0.6,
      canvasWidth: 400,
      canvasHeight: 600
    };
  }

  // ===== 生成带多图层的演示用配置（需要事先手工拆好的图层） =====
  function generateLayeredConfig(layerPaths, options) {
    const opts = options || {};
    const defaultAnchors = {
      body: [0.5, 1.0],
      head: [0.5, 0.25],
      eye_left: [0.35, 0.32],
      eye_right: [0.65, 0.32],
      mouth: [0.5, 0.55],
      hair_back: [0.5, 0.05],
      hair_front: [0.5, 0.05],
      nose: [0.5, 0.42],
      eyebrows: [0.5, 0.28]
    };

    const layers = [];
    let z = 0;
    for (const [name, path] of Object.entries(layerPaths)) {
      layers.push({
        name,
        path,
        anchor: opts.anchors?.[name] || defaultAnchors[name] || [0.5, 0.5],
        z: opts.zOrder?.[name] ?? z,
        physics: (name === 'hair_front' || name === 'hair_back') ? 'spring' : undefined
      });
      z++;
    }

    return {
      format: 'layered',
      version: 1,
      layers,
      paramBindings: {
        ParamBreath: { layer: 'body', transform: 'scaleY', range: [1.0, 1.02] },
        ParamEyeLOpen: { layer: 'eye_left', transform: 'scaleY', range: [0.1, 1] },
        ParamEyeROpen: { layer: 'eye_right', transform: 'scaleY', range: [0.1, 1] },
        ParamMouthOpenY: { layer: 'mouth', transform: 'scaleY', range: [0.3, 1.5] },
        ParamAngleX: { layer: 'head', transform: 'rotate', range: [-15, 15] },
        ParamAngleY: { layer: 'head', transform: 'rotateY', range: [-20, 20] },
        ParamBodyAngleX: { layer: 'body', transform: 'rotate', range: [-5, 5] }
      },
      expressions: expressions,
      emotionMap: { neutral: 0, joy: 1, sad: 2, angry: 3, surprised: 4 },
      motionMap: { idle: 0, nod: 1, shake_head: 2, tilt_head: 3, bounce: 4 },
      ambientStrength: opts.ambientStrength || 0.6,
      canvasWidth: opts.canvasWidth || 500,
      canvasHeight: opts.canvasHeight || 700
    };
  }

  return {
    breathing,
    blinking,
    expressions,
    motions,
    generateSimpleConfig,
    generateLayeredConfig
  };
})();
