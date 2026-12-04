const SPORT_EMOJI_MAP = {
  羽球: "🏸",
  籃球: "🏀",
  排球: "🏐",
  足球: "⚽",
  網球: "🎾",
};

function getSportEmoji(sport) {
  return SPORT_EMOJI_MAP[sport] || "🏟️";
}

function getTaiwanDateString() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date()); // YYYY-MM-DD
}

function appendBackButton(
  quickReply,
  backText = "返回上一題",
  backLabel = "⬅️ 返回上一題",
) {
  const items = [...(quickReply?.items || [])];
  items.push({
    type: "action",
    action: {
      type: "message",
      label: backLabel.substring(0, 20),
      text: backText,
    },
  });
  return { items };
}

/**
 * 步驟一：選擇運動種類
 */
function generateSportChoiceMessage() {
  return {
    type: "text",
    text: "🏟️ 請問您這次想要舉辦哪一種運動？",
    quickReply: {
      items: [
        {
          type: "action",
          action: {
            type: "message",
            label: "🏸 羽球",
            text: "我要揪團 運動:羽球",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "🏀 籃球",
            text: "我要揪團 運動:籃球",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "🏐 排球",
            text: "我要揪團 運動:排球",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "⚽ 足球",
            text: "我要揪團 運動:足球",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "🎾 網球",
            text: "我要揪團 運動:網球",
          },
        },
      ],
    },
  };
}

/**
 * 步驟二：使用 LINE 內建滾輪選擇日期（含返回上一題）
 */
function generateDatePickerMessage(sport) {
  const today = getTaiwanDateString();

  return {
    type: "text",
    text: `您選擇了【${sport}】👍\n請點擊下方按鈕選擇活動日期：`,
    quickReply: appendBackButton({
      items: [
        {
          type: "action",
          action: {
            type: "datetimepicker",
            label: "📅 選擇日期",
            data: `action=select_date&sport=${encodeURIComponent(sport)}`,
            mode: "date",
            initial: today,
            min: today,
          },
        },
      ],
    }),
  };
}

/**
 * 步驟三：使用 LINE 內建滾輪選擇時間（含返回上一題與過去時間防呆提示）
 */
function generateTimePickerMessage(sport, dateStr, errorMessage = "") {
  const prefix = errorMessage ? `⚠️ ${errorMessage}\n\n` : "";

  return {
    type: "text",
    text: `${prefix}已選擇日期【${dateStr}】👍\n請點擊下方按鈕選擇開始時間：`,
    quickReply: appendBackButton({
      items: [
        {
          type: "action",
          action: {
            type: "datetimepicker",
            label: "⏰ 選擇時間",
            data: `action=select_time&sport=${encodeURIComponent(sport)}&date=${encodeURIComponent(dateStr)}`,
            mode: "time",
            initial: "14:00",
          },
        },
      ],
    }),
  };
}

/**
 * 步驟四：要求傳送目前 GPS 位置（含返回上一題）
 */
function generateLocationRequestMessage(sport, dateStr, timeStr) {
  return {
    type: "text",
    text: `已選擇【${dateStr} ${timeStr}】👍\n請點擊下方按鈕傳送您的目前位置，我們將為您尋找附近的${sport}場地：`,
    quickReply: appendBackButton({
      items: [
        {
          type: "action",
          action: {
            type: "location",
            label: "📍 傳送我的目前位置",
          },
        },
      ],
    }),
  };
}

/**
 * 步驟五：顯示附近的運動場輪播卡片（已依距離由近到遠排序，左到右排過去）
 */
function generateNearbyLocationsFlex(venues, sport) {
  const bubbles = venues.slice(0, 10).map((venue) => {
    const query = venue.address ? `${venue.name} ${venue.address}` : venue.name;
    const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

    return {
      type: "bubble",
      size: "kilo",
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        paddingAll: "lg",
        contents: [
          {
            type: "text",
            text: venue.name,
            weight: "bold",
            size: "md",
            color: "#0d47a1",
            wrap: true,
          },
          {
            type: "text",
            text: `📍 ${venue.address || "地址未提供"}`,
            size: "xs",
            color: "#555555",
            wrap: true,
            margin: "sm",
          },
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        paddingAll: "md",
        contents: [
          {
            type: "button",
            style: "secondary",
            height: "sm",
            action: {
              type: "uri",
              label: "🗺️ 開地圖看位置",
              uri: mapUrl,
            },
          },
          {
            type: "button",
            style: "primary",
            color: "#007aff",
            height: "sm",
            action: {
              type: "message",
              label: "✅ 選這個場地",
              text: `選擇場地 ${venue.name}`,
            },
          },
        ],
      },
    };
  });

  return {
    type: "flex",
    altText: `為您找到附近的${sport}場地（由近到遠），請左右滑動確認位置後選擇`,
    contents: {
      type: "carousel",
      contents: bubbles,
    },
    quickReply: appendBackButton(
      { items: [] },
      "返回上一題",
      "⬅️ 重選時間/位置",
    ),
  };
}

/**
 * 步驟六：選擇地區身分（北中南東，含返回上一題）
 */
function generateHostChoiceMessage(locationName) {
  return {
    type: "text",
    text: `已選擇場地：${locationName} 👍\n\n請選擇您的地區身分：`,
    quickReply: appendBackButton({
      items: [
        {
          type: "action",
          action: {
            type: "message",
            label: "🏔️ 北 (北北基)",
            text: "設定地區 北 (北北基)",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "⛰️ 中 (竹苗中彰投)",
            text: "設定地區 中 (竹苗中彰投)",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "🌊 南 (雲嘉南高屏)",
            text: "設定地區 南 (雲嘉南高屏)",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "🌅 東 (宜花東)",
            text: "設定地區 東 (宜花東)",
          },
        },
      ],
    }),
  };
}

/**
 * 步驟七：選擇總需求人數（2 ~ 12 人，含返回上一題，共 12 個 quickReply items）
 */
function generateTotalCapacityMessage(errorMessage = "") {
  const prefix = errorMessage ? `⚠️ ${errorMessage}\n\n` : "";
  const items = [];
  for (let i = 2; i <= 12; i++) {
    items.push({
      type: "action",
      action: {
        type: "message",
        label: `${i} 人`,
        text: `總人數 ${i}`,
      },
    });
  }

  return {
    type: "text",
    text: `${prefix}👥 【設定總需求人數】\n請選擇這次活動需要的總人數（至少 2 人）：`,
    quickReply: appendBackButton({ items }),
  };
}

/**
 * 步驟八：選擇目前缺幾位球友（至少缺 1 人，最多缺 總人數 - 1，含返回上一題）
 */
function generateCurrentCountMessage(totalCapacity, errorMessage = "") {
  const prefix = errorMessage ? `⚠️ ${errorMessage}\n\n` : "";
  const safeTotal = Math.max(parseInt(totalCapacity, 10) || 4, 2);
  const maxMissing = Math.min(Math.max(safeTotal - 1, 1), 12);
  const items = [];

  for (let i = 1; i <= maxMissing; i++) {
    items.push({
      type: "action",
      action: {
        type: "message",
        label: `缺 ${i} 人`,
        text: `缺幾人 ${i}`,
      },
    });
  }

  return {
    type: "text",
    text: `${prefix}總需求 ${safeTotal} 人，請問『目前缺幾位球友』（至少需缺 1 人）？`,
    quickReply: appendBackButton({ items }),
  };
}

/**
 * 步驟九：發布前總確認卡片
 */
function generateConfirmEventFlex(eventData = {}) {
  const emoji = getSportEmoji(eventData.sport);
  const sport = eventData.sport || "羽球";
  const dateStr = eventData.dateStr || "未填寫";
  const timeStr = eventData.timeStr || "未填寫";
  const locationName = eventData.locationName || "未填寫";
  const regionLabel = eventData.regionLabel || "北 (北北基)";
  const totalCapacity =
    eventData.totalCapacity !== undefined && eventData.totalCapacity !== null
      ? parseInt(eventData.totalCapacity, 10)
      : 4;
  const currentCount = Number.isInteger(eventData.currentCount)
    ? eventData.currentCount
    : 0;
  const missingCount = Number.isInteger(eventData.missingCount)
    ? eventData.missingCount
    : Math.max(totalCapacity - currentCount, 0);

  return {
    type: "flex",
    altText: "請確認您的揪團資訊後再發布",
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "vertical",
        paddingAll: "md",
        backgroundColor: "#1b263b",
        contents: [
          {
            type: "text",
            text: "📋 揪團資訊總確認",
            weight: "bold",
            size: "lg",
            color: "#ffffff",
          },
          {
            type: "text",
            text: "請檢查以下內容是否正確，確認後再發布到探索揪團",
            size: "xs",
            color: "#cbd5e1",
            wrap: true,
            margin: "xs",
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "md",
        spacing: "sm",
        backgroundColor: "#111111",
        contents: [
          {
            type: "text",
            text: `${emoji} 運動項目：${sport}`,
            color: "#ffffff",
            size: "sm",
            wrap: true,
          },
          {
            type: "text",
            text: `📅 日期時間：${dateStr} ${timeStr}`,
            color: "#ffffff",
            size: "sm",
            wrap: true,
          },
          {
            type: "text",
            text: `📍 運動場地：${locationName}`,
            color: "#ffffff",
            size: "sm",
            wrap: true,
          },
          {
            type: "text",
            text: `🗺️ 地區範圍：${regionLabel}`,
            color: "#ffffff",
            size: "sm",
            wrap: true,
          },
          {
            type: "text",
            text: `👥 人數設定：目前 ${currentCount} / ${totalCapacity} 人（缺 ${missingCount} 人）`,
            color: "#1DB446",
            size: "sm",
            weight: "bold",
            wrap: true,
          },
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "md",
        spacing: "sm",
        backgroundColor: "#111111",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#1DB446",
            height: "sm",
            action: {
              type: "message",
              label: "🚀 確認發布到探索揪團",
              text: "確認發布揪團",
            },
          },
          {
            type: "button",
            style: "secondary",
            height: "sm",
            action: {
              type: "message",
              label: "⬅️ 返回上一題修改",
              text: "返回上一題",
            },
          },
        ],
      },
    },
    quickReply: appendBackButton({ items: [] }),
  };
}

/**
 * 產生最終揪團成功的卡片
 */
function generateCreateEventFlex(eventData = {}) {
  const emoji = eventData.emoji || getSportEmoji(eventData.sport);
  const sport = eventData.sport || "羽球";
  const dateStr = eventData.dateStr || "2026/03/20";
  const timeStr = eventData.timeStr || "14:00";
  const locationName = eventData.locationName || "綜合運動中心";
  const regionLabel = eventData.regionLabel || "北 (北北基)";

  const currentCount = Number.isInteger(eventData.currentCount)
    ? eventData.currentCount
    : 0;
  const totalCapacity =
    eventData.totalCapacity !== undefined && eventData.totalCapacity !== null
      ? parseInt(eventData.totalCapacity, 10)
      : 4;
  const missingCount = Number.isInteger(eventData.missingCount)
    ? eventData.missingCount
    : Math.max(totalCapacity - currentCount, 0);

  const percentage = Math.min(
    Math.round((currentCount / totalCapacity) * 100),
    100,
  );

  let regionFull = "北部";
  if (regionLabel.includes("中")) regionFull = "中部";
  else if (regionLabel.includes("南")) regionFull = "南部";
  else if (regionLabel.includes("東")) regionFull = "東部";

  const hostName = `${regionFull}匿名球友`;
  const titleText = `${emoji}${regionFull}${sport}團`;

  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationName)}`;

  const communityLinks = {
    北: "https://line.me/ti/g2/zI1FwvzJeuXH45-YyMA17nwj9n_gWmnvP6GoPw?utm_source=invitation&utm_medium=link_copy&utm_campaign=default",
    中: "https://line.me/ti/g2/Pvueb4qCxuAj0yUsnhvBRNl3bvqlz-_1JTWo3g?utm_source=invitation&utm_medium=link_copy&utm_campaign=default",
    南: "https://line.me/ti/g2/88Gg41YYy5vM_Mav8jfnwZATf4pxoybQvwfVVQ?utm_source=invitation&utm_medium=link_copy&utm_campaign=default",
    東: "https://line.me/ti/g2/IS4zQ4X9NunLkSkB5ByiDVw_BPzt5UM69Exg8w?utm_source=invitation&utm_medium=link_copy&utm_campaign=default",
  };

  let regionKey = "北";
  if (regionLabel.includes("中")) regionKey = "中";
  if (regionLabel.includes("南")) regionKey = "南";
  if (regionLabel.includes("東")) regionKey = "東";

  const targetCommunityUrl = communityLinks[regionKey];

  return {
    type: "flex",
    altText: `【揪團成立】${titleText}`,
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "horizontal",
        paddingAll: "md",
        contents: [
          {
            type: "text",
            text: titleText,
            weight: "bold",
            color: "#ffffff",
            size: "lg",
            flex: 4,
          },
          {
            type: "text",
            text: "已發布",
            color: "#1DB446",
            align: "end",
            weight: "bold",
            size: "xs",
            flex: 2,
          },
        ],
        backgroundColor: "#111111",
      },
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "md",
        spacing: "sm",
        contents: [
          {
            type: "text",
            text: `📅 日期：${dateStr} ${timeStr}`,
            color: "#ffffff",
            size: "md",
            weight: "bold",
            wrap: true,
          },
          {
            type: "text",
            text: `📍 地點：${locationName}`,
            color: "#ffffff",
            size: "sm",
            wrap: true,
          },
          {
            type: "button",
            style: "link",
            height: "sm",
            action: {
              type: "uri",
              label: "🗺️ 點擊開啟 Google Maps 查看",
              uri: mapUrl,
            },
            color: "#4A90E2",
            margin: "none",
          },
          {
            type: "text",
            text: `👤 揪團者：${hostName}`,
            color: "#aaaaaa",
            size: "sm",
          },
          {
            type: "separator",
            color: "#333333",
            margin: "md",
          },
          {
            type: "text",
            text: `目前報名 ${currentCount} / ${totalCapacity} 人（缺 ${missingCount} 人）`,
            color: "#1DB446",
            size: "md",
            weight: "bold",
            margin: "md",
          },
          {
            type: "box",
            layout: "vertical",
            margin: "xs",
            contents: [
              {
                type: "box",
                layout: "vertical",
                contents: [],
                backgroundColor: "#1DB446",
                height: "6px",
                width: `${percentage}%`,
              },
            ],
            backgroundColor: "#333333",
            height: "6px",
            cornerRadius: "3px",
          },
        ],
        backgroundColor: "#111111",
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "md",
        spacing: "sm",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#1DB446",
            height: "sm",
            action: {
              type: "uri",
              label: `💬 加入${regionFull}地區 LINE 社群`,
              uri: targetCommunityUrl,
            },
          },
          {
            type: "button",
            style: "primary",
            color: "#2E7d32",
            height: "sm",
            action: {
              type: "postback",
              label: "🎉 揪團已成功發布",
              data: `action=done&sport=${sport}`,
            },
          },
        ],
        backgroundColor: "#111111",
      },
    },
  };
}

/**
 * 【場地查詢】步驟一：選擇運動種類
 */
function generateSearchSportMessage() {
  return {
    type: "text",
    text: "🔍 【附近場地查詢】\n請問您想找哪一種運動的場地？",
    quickReply: {
      items: [
        {
          type: "action",
          action: {
            type: "message",
            label: "🏸 羽球",
            text: "找場地 運動:羽球",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "🏀 籃球",
            text: "找場地 運動:籃球",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "🏐 排球",
            text: "找場地 運動:排球",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "⚽ 足球",
            text: "找場地 運動:足球",
          },
        },
        {
          type: "action",
          action: {
            type: "message",
            label: "🎾 網球",
            text: "找場地 運動:網球",
          },
        },
      ],
    },
  };
}

/**
 * 【場地查詢】步驟二：要求傳送目前位置
 */
function generateSearchLocationRequestMessage(sport) {
  return {
    type: "text",
    text: `已選擇查詢【${sport}】場地 👍\n請點擊下方按鈕傳送您的目前位置：`,
    quickReply: {
      items: [
        {
          type: "action",
          action: {
            type: "location",
            label: "📍 傳送我的目前位置",
          },
        },
      ],
    },
  };
}

/**
 * 【場地查詢】步驟三：顯示附近場地結果卡片（由近到遠）
 */
function generateNearbyVenuesFlex(venues, sport) {
  const bubbles = venues.slice(0, 10).map((venue) => {
    const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.name)}&query_place_id=${venue.place_id}`;

    return {
      type: "bubble",
      size: "kilo",
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        paddingAll: "lg",
        contents: [
          {
            type: "text",
            text: venue.name,
            weight: "bold",
            size: "md",
            color: "#0d47a1",
            wrap: true,
          },
          {
            type: "text",
            text: `📍 ${venue.address}`,
            size: "xs",
            color: "#666666",
            wrap: true,
            margin: "sm",
          },
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "md",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#007aff",
            height: "sm",
            action: {
              type: "uri",
              label: "🗺️ 開啟 Google Maps",
              uri: mapUrl,
            },
          },
        ],
      },
    };
  });

  return {
    type: "flex",
    altText: `為您找到附近的${sport}場地`,
    contents: {
      type: "carousel",
      contents: bubbles,
    },
  };
}

module.exports = {
  getSportEmoji,
  generateSportChoiceMessage,
  generateDatePickerMessage,
  generateTimePickerMessage,
  generateLocationRequestMessage,
  generateNearbyLocationsFlex,
  generateHostChoiceMessage,
  generateTotalCapacityMessage,
  generateCurrentCountMessage,
  generateConfirmEventFlex,
  generateCreateEventFlex,
  generateSearchSportMessage,
  generateSearchLocationRequestMessage,
  generateNearbyVenuesFlex,
};
