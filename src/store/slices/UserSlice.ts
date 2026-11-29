import { createSlice, PayloadAction } from '@reduxjs/toolkit'

import type { UserState, AccountRow, ContactRow } from '../rootState'

const initialState: UserState = {
  IsAuth: false,
  Seed: null,
  Address: null,
  Nickname: null,
  UserError: null,

  AccountList: [],

  // contact
  ContactList: [],
  ContactMap: {},

  // follow
  FollowList: [],
  // friend
  FriendList: []
}

const UserSlice = createSlice({
  name: 'User',
  initialState,
  reducers: {
    // The reducer only resets the session — the seed/address are delivered by
    // loginSuccess after verification. But the ACTION still carries
    // { seed, address } because saga `handleLogin` reads them from the payload
    // (UserSaga.js: handleLogin({ payload }) -> payload.address / payload.seed).
    // `prepare` preserves that payload while keeping the reducer signature
    // payload-free, which is why the action creator accepts an argument even
    // though the reducer below ignores it.
    loginStart: {
      reducer: (state) => {
        state.UserError = null
        state.IsAuth = false
        state.Seed = null
        state.Address = null
        state.Nickname = null
      },
      prepare: (payload: { seed: string; address: string | null }) => ({ payload })
    },
    loginSuccess: (state, action: PayloadAction<{ seed: string; address: string | null; nickname: string }>) => {
      state.UserError = null
      state.IsAuth = true
      state.Seed = action.payload.seed
      state.Address = action.payload.address
      state.Nickname = action.payload.nickname
    },
    logoutStart: (state) => {
      state.UserError = null
      state.IsAuth = false
      state.Seed = null
      state.Address = null
      state.Nickname = null
    },
    setNickname: (state, action: PayloadAction<string>) => {
      state.Nickname = action.payload
    },

    // local account
    loadAccountListStart: (state) => {
      state.AccountList = []
    },
    loadAccountListSuccess: (state, action: PayloadAction<{ account_list: AccountRow[] }>) => {
      state.AccountList = action.payload.account_list
    },

    // contact
    setContactList: (
      state,
      action: PayloadAction<{ contact_list: ContactRow[]; contact_map: Record<string, string> }>
    ) => {
      state.ContactList = action.payload.contact_list
      state.ContactMap = action.payload.contact_map
    },
    setFollowList: (state, action: PayloadAction<string[]>) => {
      state.FollowList = action.payload
    },
    setFriendList: (state, action: PayloadAction<string[]>) => {
      state.FriendList = action.payload
    },

    setUserError: (state, action: PayloadAction<string | null>) => {
      state.UserError = action.payload
    }
  }
})

export const {
  loginStart,
  loginSuccess,
  logoutStart,
  setNickname,

  loadAccountListStart,
  loadAccountListSuccess,

  setContactList,
  setFollowList,
  setFriendList,

  setUserError
} = UserSlice.actions
export default UserSlice.reducer
