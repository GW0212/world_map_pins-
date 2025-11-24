// Basic Leaflet map setup
const map = L.map('map', {
  worldCopyJump: true
}).setView([20, 0], 2);

// Disable double click zoom so we can use double click for pin creation
map.doubleClickZoom.disable();

// Satellite tile layer (Esri World Imagery)
L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  {
    maxZoom: 18,
    attribution:
      'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community'
  }
).addTo(map);

const hoverLocationText = document.getElementById('location-text');
const hoverCoordText = document.getElementById('coord-text');
const hoverAddressText = document.getElementById('address-text');
const pinListEl = document.getElementById('pin-list');
const clearAllBtn = document.getElementById('clear-all');
const myLocationBtn = document.getElementById('my-location-btn');
const pinSearchInput = document.getElementById('pin-search');
const pinCategoryFilter = document.getElementById('pin-category-filter');
const sidebarToggleBtn = document.getElementById('sidebar-toggle');

let hoverTimer = null;
let lastHoverLatLng = null;

// Pin state
let pins = [];
const markers = new Map();
const STORAGE_KEY = 'worldMapPins_v2';

// Filters
let searchText = '';
let filterCategory = 'all';

// Category list & icon class mapping
const CATEGORIES = ['기본', '집', '직장', '여행', '메모', '기타'];
const CATEGORY_ICON_CLASS = {
  '기본': 'cat-default',
  '집': 'cat-home',
  '직장': 'cat-work',
  '여행': 'cat-travel',
  '메모': 'cat-note',
  '기타': 'cat-other'
};

// Group (category) collapse state
let collapsedCategories = {};
const COLLAPSE_STORAGE_KEY = 'worldMapPins_collapsedCategories_v1';

// -----------------------------
// 초기 위치 설정 (지오로케이션 + IP)
// -----------------------------
initInitialLocation();

function initInitialLocation() {
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const zoom = accuracy && accuracy < 150 ? 16 : 15;
        moveToLocation(latitude, longitude, zoom);
        updateCoordText({ lat: latitude, lng: longitude });
        reverseGeocode(latitude, longitude);
      },
      () => {
        locateByIp();
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 300000
      }
    );
  } else {
    locateByIp();
  }
}

if (myLocationBtn) {
  myLocationBtn.addEventListener('click', () => {
    initInitialLocation();
  });
}

async function locateByIp() {
  try {
    const res = await fetch('https://ipapi.co/json/');
    if (!res.ok) throw new Error('IP 위치 조회 실패');

    const data = await res.json();
    const lat = data.latitude;
    const lng = data.longitude;
    if (typeof lat === 'number' && typeof lng === 'number') {
      moveToLocation(lat, lng, 14);

      const country = data.country_name || '알 수 없는 국가';
      const city = data.city || '';
      if (city) {
        hoverLocationText.textContent = `국가: ${country} · 도시: ${city}`;
      } else {
        hoverLocationText.textContent = `국가: ${country}`;
      }
      updateCoordText({ lat, lng });
      reverseGeocode(lat, lng);
    }
  } catch (err) {
    console.error(err);
  }
}

function moveToLocation(lat, lng, zoom) {
  map.setView([lat, lng], zoom);
}

// -----------------------------
// 공통 유틸
// -----------------------------
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function findPinById(id) {
  return pins.find((p) => p.id === id);
}

function getIconForPin(pin) {
  const cat = pin.category && CATEGORY_ICON_CLASS[pin.category]
    ? CATEGORY_ICON_CLASS[pin.category]
    : 'cat-default';
  return L.divIcon({
    className: `pin-marker ${cat}`,
    iconSize: [16, 16],
    iconAnchor: [8, 8]
  });
}

// -----------------------------
// 메인 로직
// -----------------------------
loadCollapsedCategories();
loadPinsFromStorage();
renderPinList();

map.on('mousemove', (e) => {
  lastHoverLatLng = e.latlng;
  updateCoordText(e.latlng);

  if (hoverTimer) clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => {
    if (lastHoverLatLng) {
      reverseGeocode(lastHoverLatLng.lat, lastHoverLatLng.lng);
    }
  }, 1200);
});

// 지도 빈 공간 더블클릭 시 새 핀 생성
map.on('dblclick', (e) => {
  // 마커 아이콘 더블클릭이면 무시 (마커 더블클릭 핸들러에서 처리)
  if (
    e.originalEvent &&
    e.originalEvent.target &&
    e.originalEvent.target.classList.contains('leaflet-marker-icon')
  ) {
    return;
  }
  createPin(e.latlng.lat, e.latlng.lng);
});

function updateCoordText(latlng) {
  const lat = Number(latlng.lat).toFixed(5);
  const lng = Number(latlng.lng).toFixed(5);
  hoverCoordText.textContent = `위도: ${lat}, 경도: ${lng}`;
}

async function reverseGeocode(lat, lng) {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=ko`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('reverse geocode failed');
    const data = await res.json();

    const country = data.countryName || '알 수 없는 국가';
    const city =
      data.city ||
      data.locality ||
      (data.localityInfo &&
        data.localityInfo.administrative &&
        data.localityInfo.administrative[0] &&
        data.localityInfo.administrative[0].name) ||
      '';

    if (city) {
      hoverLocationText.textContent = `국가: ${country} · 도시: ${city}`;
    } else {
      hoverLocationText.textContent = `국가: ${country}`;
    }

    const subdivision = data.principalSubdivision || '';
    const locality =
      data.locality ||
      (data.localityInfo &&
        data.localityInfo.locality &&
        data.localityInfo.locality[0] &&
        data.localityInfo.locality[0].name) ||
      '';

    const parts = [];
    if (country) parts.push(country);
    if (subdivision && subdivision !== country) parts.push(subdivision);
    if (city && city !== locality) parts.push(city);
    if (locality && !parts.includes(locality)) parts.push(locality);

    if (parts.length > 0) {
      hoverAddressText.textContent = '주소: ' + parts.join(' ');
    }
  } catch (err) {
    console.error(err);
  }
}

function createPin(lat, lng) {
  const pin = {
    id: Date.now().toString(),
    name: `Pin ${pins.length + 1}`,
    lat,
    lng,
    category: '기본',
    memo: ''
  };

  pins.push(pin);
  createMarkerForPin(pin);
  savePinsToStorage();
  renderPinList();
}

function createMarkerForPin(pin) {
  const marker = L.marker([pin.lat, pin.lng], {
    draggable: true,
    icon: getIconForPin(pin)
  }).addTo(map);
  marker._pinId = pin.id;

  const buildPopupHtml = (p) => {
    return `
      <div class="popup-content">
        <input type="text" class="popup-pin-name" value="${escapeHtml(
          p.name
        )}" />
      </div>
    `;
  };

  marker.bindPopup(buildPopupHtml(pin), {
    autoClose: true,
    closeOnClick: true
  });

  // 단일 클릭: 중앙으로 이동만 (팝업 열지 않음)
  marker.on('click', () => {
    map.setView([pin.lat, pin.lng], Math.max(map.getZoom(), 15));
  });

  // 더블클릭: 중앙 이동 + 팝업 열기 (이름 수정 가능)
  marker.on('dblclick', (e) => {
    if (e && e.originalEvent) {
      L.DomEvent.stopPropagation(e);
    }
    map.setView([pin.lat, pin.lng], Math.max(map.getZoom(), 15));
    const latest = findPinById(pin.id);
    if (latest) {
      marker.setPopupContent(buildPopupHtml(latest));
    }
    marker.openPopup();
  });

  // 팝업 열릴 때 이름 입력 이벤트 연결
  marker.on('popupopen', () => {
    const latest = findPinById(pin.id);
    if (!latest) return;
    marker.setPopupContent(buildPopupHtml(latest));

    setTimeout(() => {
      const popup = marker.getPopup();
      if (!popup) return;
      const el = popup.getElement();
      if (!el) return;
      const input = el.querySelector('.popup-pin-name');
      if (!input) return;

      input.addEventListener('input', () => {
        const p = findPinById(pin.id);
        if (!p) return;
        p.name = input.value || '이름 없는 Pin';
        savePinsToStorage();
        renderPinList();
      });

      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          input.blur();
        }
      });

      input.focus();
      input.select();
    }, 0);
  });

  // 팝업 X로 닫더라도 삭제는 하지 않음
  marker.on('popupclose', () => {});

  marker.on('dragend', () => {
    const pos = marker.getLatLng();
    const p = findPinById(pin.id);
    if (!p) return;
    p.lat = pos.lat;
    p.lng = pos.lng;
    savePinsToStorage();
    renderPinList();
  });

  markers.set(pin.id, marker);
}

function removeMarkerForPin(id) {
  const marker = markers.get(id);
  if (marker) {
    marker.off();
    map.removeLayer(marker);
    markers.delete(id);
  }
}

function savePinsToStorage() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pins));
  } catch (err) {
    console.error(err);
  }
}

function loadPinsFromStorage() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const loaded = JSON.parse(stored);
      pins = Array.isArray(loaded) ? loaded : [];
    } else {
      pins = [];
    }
  } catch (err) {
    console.error(err);
    pins = [];
  }

  pins.forEach((p) => {
    if (!p.category || !CATEGORIES.includes(p.category)) p.category = '기본';
    if (typeof p.memo !== 'string') p.memo = '';
    createMarkerForPin(p);
  });
}

// -----------------------------
// 그룹(카테고리) 접기 상태 로드/저장
// -----------------------------
function loadCollapsedCategories() {
  try {
    const stored = localStorage.getItem(COLLAPSE_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && typeof parsed === 'object') {
        collapsedCategories = parsed;
      } else {
        collapsedCategories = {};
      }
    } else {
      collapsedCategories = {};
    }
  } catch {
    collapsedCategories = {};
  }
}

function saveCollapsedCategories() {
  try {
    localStorage.setItem(
      COLLAPSE_STORAGE_KEY,
      JSON.stringify(collapsedCategories)
    );
  } catch (err) {
    console.error(err);
  }
}

// -----------------------------
// Pin 리스트 렌더링 (카테고리 그룹 + 상세 검색)
// -----------------------------
function renderPinList() {
  pinListEl.innerHTML = '';

  const normalizedSearch = searchText.trim().toLowerCase();
  const isTagSearch = normalizedSearch.startsWith('#');

  let filtered = pins;
  if (filterCategory !== 'all') {
    filtered = filtered.filter((p) => p.category === filterCategory);
  }
  if (normalizedSearch) {
    filtered = filtered.filter((p) => {
      const name = (p.name || '').toLowerCase();
      const memo = (p.memo || '').toLowerCase();

      if (isTagSearch) {
        // #태그 검색: 정확한 "#tag" 문자열을 포함하는지 확인
        return (
          name.includes(normalizedSearch) || memo.includes(normalizedSearch)
        );
      } else {
        // 일반 검색: 이름/메모 내 부분 일치
        return name.includes(normalizedSearch) || memo.includes(normalizedSearch);
      }
    });
  }

  if (filtered.length === 0) {
    const emptyEl = document.createElement('li');
    emptyEl.className = 'pin-item';
    emptyEl.style.cursor = 'default';
    emptyEl.textContent = pins.length
      ? '검색/필터 조건에 맞는 Pin이 없습니다.'
      : '저장된 Pin이 없습니다. 지도를 더블 클릭해 추가하세요.';
    pinListEl.appendChild(emptyEl);
    return;
  }

  // 카테고리별 그룹핑
  CATEGORIES.forEach((cat) => {
    const pinsInCat = filtered.filter((p) => p.category === cat);
    if (!pinsInCat.length) return;

    const header = document.createElement('li');
    header.className = 'pin-group-header';
    if (collapsedCategories[cat]) {
      header.classList.add('collapsed');
    }
    header.dataset.category = cat;

    const arrow = document.createElement('div');
    arrow.className = 'group-arrow';

    const label = document.createElement('div');
    label.className = 'group-label';
    label.textContent = `${cat}`;

    const count = document.createElement('div');
    count.className = 'group-count';
    count.textContent = `${pinsInCat.length}개`;

    header.appendChild(arrow);
    header.appendChild(label);
    header.appendChild(count);

    header.addEventListener('click', () => {
      collapsedCategories[cat] = !collapsedCategories[cat];
      saveCollapsedCategories();
      renderPinList();
    });

    pinListEl.appendChild(header);

    if (collapsedCategories[cat]) {
      return; // 이 카테고리는 접혀 있으므로 항목 렌더링하지 않음
    }

    pinsInCat.forEach((pin) => {
      const li = document.createElement('li');
      li.className = 'pin-item';
      li.dataset.id = pin.id;

      const row = document.createElement('div');
      row.className = 'pin-row';

      const nameInput = document.createElement('input');
      nameInput.className = 'pin-name-input';
      nameInput.value = pin.name;
      nameInput.title = 'Pin 이름을 수정할 수 있습니다.';

      nameInput.addEventListener('input', () => {
        const p = findPinById(pin.id);
        if (!p) return;
        p.name = nameInput.value || '이름 없는 Pin';
        savePinsToStorage();
      });

      const categorySelect = document.createElement('select');
      categorySelect.className = 'pin-category-select';
      CATEGORIES.forEach((c) => {
        const opt = document.createElement('option');
        opt.value = c;
        opt.textContent = c;
        if (pin.category === c) opt.selected = true;
        categorySelect.appendChild(opt);
      });

      categorySelect.addEventListener('change', () => {
        const p = findPinById(pin.id);
        if (!p) return;
        p.category = categorySelect.value;
        savePinsToStorage();

        // 마커 아이콘 즉시 반영
        const marker = markers.get(pin.id);
        if (marker) {
          marker.setIcon(getIconForPin(p));
        }

        // 카테고리가 바뀌면 그룹이 달라지므로 전체 리렌더
        renderPinList();
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'pin-delete-btn';
      deleteBtn.textContent = '삭제';
      deleteBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        deletePin(pin.id);
      });

      row.appendChild(nameInput);
      row.appendChild(categorySelect);
      row.appendChild(deleteBtn);

      const coords = document.createElement('div');
      coords.className = 'pin-coords';
      coords.textContent = `위도: ${pin.lat.toFixed(5)}, 경도: ${pin.lng.toFixed(
        5
      )}`;

      const memoArea = document.createElement('textarea');
      memoArea.className = 'pin-memo';
      memoArea.placeholder = '이 위치에 대한 메모를 작성하세요. (예: #여행 #맛집)';
      memoArea.value = pin.memo || '';

      memoArea.addEventListener('input', () => {
        const p = findPinById(pin.id);
        if (!p) return;
        p.memo = memoArea.value;
        savePinsToStorage();
      });

      li.appendChild(row);
      li.appendChild(coords);
      li.appendChild(memoArea);

      // 리스트 클릭: 핀을 화면 중앙에 표시 (팝업 없음)
      li.addEventListener('click', () => {
        const marker = markers.get(pin.id);
        if (!marker) return;
        map.setView([pin.lat, pin.lng], Math.max(map.getZoom(), 15));
      });

      pinListEl.appendChild(li);
    });
  });
}

function deletePin(id) {
  pins = pins.filter((p) => p.id !== id);
  removeMarkerForPin(id);
  savePinsToStorage();
  renderPinList();
}

clearAllBtn.addEventListener('click', () => {
  if (!pins.length) return;
  const ok = confirm('저장된 모든 Pin을 삭제하시겠습니까?');
  if (!ok) return;

  pins.forEach((p) => removeMarkerForPin(p.id));
  pins = [];
  savePinsToStorage();
  renderPinList();
});

if (pinSearchInput) {
  pinSearchInput.addEventListener('input', () => {
    searchText = pinSearchInput.value || '';
    renderPinList();
  });
}

if (pinCategoryFilter) {
  pinCategoryFilter.addEventListener('change', () => {
    filterCategory = pinCategoryFilter.value || 'all';
    renderPinList();
  });
}

if (sidebarToggleBtn) {
  sidebarToggleBtn.addEventListener('click', () => {
    document.body.classList.toggle('mobile-sidebar-open');
  });
}
