import { createSlice } from '@reduxjs/toolkit'
import type { PayloadAction } from '@reduxjs/toolkit'
import type { CommonState, ConfirmPopupState } from '../rootState'

const initialState: CommonState = {
  AppBaseDir: null,

  ConfirmPopup: null,

  FlashNoticeMessage: null,
  FlashNoticeDuration: 0,

  DisplayJson: null,
  DisplayJsonOption: false,

  // Whether the main window currently has OS focus (not minimized/hidden).
  // Used to decide if an incoming chat message is "actively being viewed".
  WindowFocused: true,
  // Current route pathname (e.g. '/chat', '/bulletin'). Tracked so the
  // message handler knows if the user is on the chat page.
  CurrentRoute: '/'
}

const CommonSlice = createSlice({
  name: 'Common',
  initialState,
  reducers: {
    setAppBaseDir: (state, action: PayloadAction<string | null>) => {
      state.AppBaseDir = action.payload
    },

    setConfirmPopup: (state, action: PayloadAction<ConfirmPopupState | null>) => {
      state.ConfirmPopup = action.payload
    },

    // message 可为 null：FlashNotice 用它来清除当前提示
    setFlashNoticeMessage: (state, action: PayloadAction<{ message: string | null; duration: number }>) => {
      state.FlashNoticeMessage = action.payload.message
      state.FlashNoticeDuration = action.payload.duration
    },
    // json 可为 null：JsonDiv 用它来关闭面板
    setDisplayJson: (state, action: PayloadAction<{ json: string | null; isExpand: boolean }>) => {
      state.DisplayJson = action.payload.json
      state.DisplayJsonOption = action.payload.isExpand
    },
    setWindowFocused: (state, action: PayloadAction<boolean>) => {
      state.WindowFocused = action.payload
    },
    setCurrentRoute: (state, action: PayloadAction<string>) => {
      state.CurrentRoute = action.payload
    }
  }
})

export const {
  setAppBaseDir,
  setConfirmPopup,
  setFlashNoticeMessage,
  setDisplayJson,
  setWindowFocused,
  setCurrentRoute
} = CommonSlice.actions
export default CommonSlice.reducer
