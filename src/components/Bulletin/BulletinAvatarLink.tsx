import { memo } from 'react'
import { useDispatch } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import AvatarImage from '../AvatarImage'
import { setBulletinAddress } from '../../store/slices/MessengerSlice'

const BulletinAvatarLink = ({ address, classNames }: { address: string | null; classNames?: string }) => {

  const dispatch = useDispatch()
  const navigate = useNavigate()

  const goto_address = (address: string | null) => {
    dispatch(setBulletinAddress(address))
    navigate('/bulletin_address')
  }

  return (
    <AvatarImage address={address} classNames={classNames} onClick={() => goto_address(address)} />
  )
}

export default memo(BulletinAvatarLink)
