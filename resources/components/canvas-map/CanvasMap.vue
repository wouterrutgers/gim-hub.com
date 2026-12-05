<script setup>
  import { onBeforeUnmount, onMounted, ref, watch } from "vue";
  import { useGroupStore } from "../../stores/group";
  import { useImageStore } from "../../stores/images";
  import { useMapStore } from "../../stores/map";
  import { CanvasMapRenderer } from "./canvas-map-renderer";
  import { Context2DScaledWrapper } from "./canvas-wrapper";
  import { Vec2D } from "./coordinates";
  import "./canvas-map.css";

  const props = defineProps({
    interactive: { type: Boolean, required: true },
    active: { type: Boolean, default: true },
  });

  const groupStore = useGroupStore();
  const imageStore = useImageStore();
  const mapStore = useMapStore();

  const canvas = ref(null);

  let pixelRatio = 1;
  let animationFrameHandle;
  let motionPreference;

  function updateMotionPreference() {
    if (mapStore.renderer) {
      mapStore.renderer.reducedMotion = motionPreference.matches;
      mapStore.renderer.forceRenderNextFrame = true;
    }
  }

  onMounted(function initializeCanvasMap() {
    motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    motionPreference.addEventListener("change", updateMotionPreference);
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);
    canvas.value.addEventListener("wheel", handleWheel, { passive: false });
    CanvasMapRenderer.load(imageStore.getImageUrl).then(
      function storeRenderer(mapRenderer) {
        if (!canvas.value) {
          mapRenderer.dispose();

          return;
        }

        mapRenderer.reducedMotion = motionPreference.matches;
        mapStore.setRenderer(mapRenderer);
      },
      function reportRendererError(reason) {
        console.error("Failed to build renderer:", reason);
      },
    );
  });

  onBeforeUnmount(function cleanupCanvasMap() {
    motionPreference.removeEventListener("change", updateMotionPreference);
    window.removeEventListener("resize", resizeCanvas);
    canvas.value?.removeEventListener("wheel", handleWheel);
    window.cancelAnimationFrame(animationFrameHandle);
    mapStore.renderer?.dispose();
    mapStore.setRenderer(undefined);
  });

  function resizeCanvas() {
    if (!canvas.value || !props.active) {
      return;
    }

    pixelRatio = window.devicePixelRatio;
    canvas.value.width = Math.max(canvas.value.offsetWidth * pixelRatio, 1);
    canvas.value.height = Math.max(canvas.value.offsetHeight * pixelRatio, 1);

    if (mapStore.renderer) {
      mapStore.renderer.forceRenderNextFrame = true;
      mapStore.renderer.update(createContext());
    }
  }

  function createContext() {
    return new Context2DScaledWrapper({ pixelRatio, context: canvas.value.getContext("2d") });
  }

  function render() {
    if (!canvas.value || !mapStore.renderer || !props.active) {
      return;
    }

    mapStore.renderer.update(createContext());
    animationFrameHandle = window.requestAnimationFrame(render);
  }

  function resumeRendering() {
    window.cancelAnimationFrame(animationFrameHandle);

    if (props.active && mapStore.renderer) {
      mapStore.renderer.lastUpdateTime = performance.now();
      resizeCanvas();
      render();
    }
  }

  watch(() => props.active, resumeRendering);

  function handleKeyDown(event) {
    const renderer = mapStore.renderer;

    if (!props.interactive || !renderer || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    switch (event.key) {
      case "ArrowUp":
        renderer.panMap(0, -1);

        break;
      case "ArrowDown":
        renderer.panMap(0, 1);

        break;
      case "ArrowLeft":
        renderer.panMap(-1, 0);

        break;
      case "ArrowRight":
        renderer.panMap(1, 0);

        break;
      case "+":
      case "=":
        renderer.zoomMap(0.8);

        break;
      case "-":
        renderer.zoomMap(1.25);

        break;
      default:
        return;
    }

    event.preventDefault();
  }

  function handleWheel(event) {
    event.preventDefault();
    mapStore.renderer?.handleScroll(event.deltaY);
  }

  function handlePointerDown({ clientX, clientY, pointerId }) {
    mapStore.renderer?.handlePointerDown(Vec2D.create({ x: clientX, y: clientY }), pointerId);
  }

  function handlePointerMove({ clientX, clientY, pointerId }) {
    mapStore.renderer?.handlePointerMove(
      Vec2D.create({ x: clientX, y: clientY }),
      pointerId,
      createContext().getCanvasExtent(),
    );
  }

  watch(
    [
      function getRenderer() {
        return mapStore.renderer;
      },
      function getMemberCoordinates() {
        return mapStore.memberCoordinates;
      },
      function getMemberNames() {
        return groupStore.memberNames;
      },
    ],
    function updatePlayerPositions([mapRenderer, positions, members]) {
      mapRenderer?.tryUpdatePlayerPositions(positions, members);
    },
    { immediate: true },
  );

  watch(
    [
      function getRenderer() {
        return mapStore.renderer;
      },
      function isInteractive() {
        return props.interactive;
      },
    ],
    function updateInteractive([mapRenderer, interactive]) {
      mapRenderer?.setInteractive(interactive);
    },
    { immediate: true },
  );

  watch(
    function getRenderer() {
      return mapStore.renderer;
    },
    function connectRendererCallbacks(mapRenderer, previousRenderer) {
      if (previousRenderer) {
        previousRenderer.onHoveredCoordinatesUpdate = undefined;
        previousRenderer.onDraggingUpdate = undefined;
        previousRenderer.onFollowPlayerUpdate = undefined;
        previousRenderer.onVisiblePlaneUpdate = undefined;
      }

      if (!mapRenderer) {
        return;
      }

      mapRenderer.onHoveredCoordinatesUpdate = function updateCoordinates(value) {
        mapStore.coordinates = value;
      };
      mapRenderer.onDraggingUpdate = function updateDragging(value) {
        mapStore.dragging = value;
      };
      mapRenderer.onFollowPlayerUpdate = function updateFollowedPlayer(value) {
        mapStore.followedPlayer = value;
      };
      mapRenderer.onVisiblePlaneUpdate = function updateVisiblePlane(value) {
        mapStore.visiblePlane = value;
      };
      resumeRendering();
    },
  );
</script>

<template>
  <div id="canvas-map-container">
    <canvas
      id="canvas-map"
      ref="canvas"
      :class="{ dragging: mapStore.dragging, interactive: props.interactive }"
      :aria-hidden="!props.interactive"
      :role="props.interactive ? 'application' : undefined"
      :aria-label="props.interactive ? 'World map' : undefined"
      :aria-description="props.interactive ? 'Use the arrow keys to pan and plus or minus to zoom.' : undefined"
      :tabindex="props.interactive ? 0 : undefined"
      @keydown="handleKeyDown"
      @pointermove="handlePointerMove"
      @pointerdown="handlePointerDown"
      @pointerup="mapStore.renderer?.handlePointerUp($event.pointerId)"
      @pointerleave="mapStore.renderer?.handlePointerLeave($event.pointerId)"
      @pointercancel="mapStore.renderer?.handlePointerLeave($event.pointerId)"
    />
  </div>
</template>
