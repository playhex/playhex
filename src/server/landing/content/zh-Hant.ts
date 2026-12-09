import type { LandingContent } from './LandingContent.js';

export default {
    metaTitle: '免費線上玩六貫棋 Hex',
    metaDescription: '免費線上玩棋盤遊戲六貫棋（Hex，又稱六角棋、納許棋），與世界各地的玩家或 AI 對弈。即時對局、通訊對局、錦標賽、謎題和 AI 棋局分析。',

    nav: {
        play: '對弈',
        tournaments: '錦標賽',
        ladder: '山丘之王',
        puzzles: '謎題',
        tutorial: '學習',
        language: '語言',
    },

    hero: {
        title: '線上玩六貫棋 Hex',
        subtitle: '免費與世界各地的玩家或 AI 下棋盤遊戲六貫棋（Hex，又稱六角棋、納許棋）。',
        tagline: '易學難精。',
        cta: '立即開始',
        ctaSecondary: '學習規則',
    },

    features: {
        live: {
            title: '即時對局',
            text: '下快棋，或使用可自訂的時限慢慢思考。預下功能讓你能立即應對，對局中還可以和對手聊天。',
            imageAlt: 'PlayHex 上的一盤即時六貫棋對局',
            linkLabel: '尋找對手',
            highlights: ['預下，即時應對', '各種棋盤尺寸，最大可超過 19×19'],
        },
        correspondence: {
            title: '通訊對局',
            text: '按自己的節奏下棋，每天一步或更多。條件著法讓你不必等待對手，就能預先走完梯子和強制變化。',
            imageAlt: '通訊對局中的條件著法樹',
            linkLabel: '下通訊對局',
            highlights: ['條件著法', '輪到你時傳送通知'],
        },
        ai_analysis: {
            title: 'AI 棋局分析',
            text: '對局結束後，AI 會分析每一步棋：查看最佳著法、你的失誤，以及對局中每個時刻誰佔優勢。',
            imageAlt: 'AI 分析棋局的勝率圖',
            linkLabel: '下一局',
            highlights: ['找出你的失誤，以及原本能挽救局面的一步', '勝率曲線'],
        },
        ranked: {
            title: '積分賽',
            text: '取得等級分，與實力相近的對手對弈，並透過等級分曲線追蹤自己的進步。',
            imageAlt: '玩家等級分歷史曲線',
            linkLabel: '下一盤積分賽',
            highlights: ['即時與通訊對局都計算等級分', '與每位對手的對戰統計'],
        },
        devices: {
            title: '手機和電腦',
            text: 'PlayHex 可在手機、平板和電腦的瀏覽器中執行。不需安裝，對局會在各裝置間同步。',
            imageAlt: '手機上的六貫棋對局',
            linkLabel: '在瀏覽器中對弈',
            highlights: ['可安裝為應用程式', '對局在裝置間同步'],
        },
        tournaments: {
            title: '錦標賽',
            text: '參加瑞士制或淘汰制錦標賽，即時或通訊形式皆可，還有定期舉行的系列賽，每週與同一群玩家交手。',
            imageAlt: '六貫棋錦標賽結果',
            linkLabel: '查看錦標賽',
            highlights: ['瑞士制、循環賽和淘汰賽', '定期舉辦的系列賽'],
        },
        ladder: {
            title: '山丘之王',
            text: '挑戰排名在你之上的玩家，贏下對局並取代他們的位置。登上頂峰，守住你的排名。',
            imageAlt: '山丘之王排名',
            linkLabel: '登上山丘',
            highlights: ['即時與通訊對局', '歷任王者的紀錄'],
        },
        puzzles: {
            title: '謎題',
            text: '用社群創作的謎題訓練戰術，從入門到專家等級，依合集分類。',
            imageAlt: '一道六貫棋謎題',
            linkLabel: '解謎題',
            highlights: ['人人都能建立和解答謎題', '完整的謎題編輯器，可檢查謎題是否有錯誤'],
        },
        bots: {
            title: '與 AI 對弈',
            text: '與多種強度的機器人練習，從入門到非常強，離線也可以。',
            imageAlt: '與六貫棋 AI 的對局',
            linkLabel: '與 AI 對弈',
            highlights: ['多種強度等級', '離線也能玩'],
        },
        tutorial: {
            title: '互動式教學',
            text: '六貫棋只有兩條規則。透過互動式教學幾分鐘就能學會，接著了解基本策略。',
            imageAlt: '六貫棋互動式教學',
            linkLabel: '開始教學',
            highlights: ['幾分鐘學會規則', '基本策略'],
        },
    },

    footer: {
        cta: '準備好連接你的兩邊了嗎？',
        free: 'PlayHex 免費、開放原始碼、無廣告。',
    },
} satisfies LandingContent;
