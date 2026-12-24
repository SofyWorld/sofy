import Foundation
import Observation
import os
import SofyWire
import SofyLog

private let accountLog = Logger.sofy("account")

/// 这台设备上的这个号：登测试号、退出、删号、清空数据、登录失效，和这台设备的推送（通知开关、推送 token）。
/// 离开首页（退出、删号、清空、失效）时由 clearLocalState 把各个 store 清干净，再交给 AccountGate 回登录页或引导页。
@MainActor
@Observable
public final class AccountController {
    /// 他在设置里关掉了 Sofy 的通知：这台设备记着，关着时连上不报推送 token。
    public private(set) var notificationsOn: Bool

    /// 清掉这台设备上各个 store 的状态和本机缓存（HomeStores 接上），对话流一起清空。
    @ObservationIgnored var clearLocalState: () -> Void = {}
    /// 换了号（登了测试号）：对话、主控台的本机缓存改用新号存。
    @ObservationIgnored var onAccountChange: (_ accountId: String?) -> Void = { _ in }

    /// 账号这边碰到的外面：登录页的去留（AccountGate）、这台设备上关于他的东西、推送 token。正式跑用 `.live`。
    public struct Environment {
        /// 退出登录、删号、登录失效之后回登录页。
        public var signedOut: @MainActor () -> Void
        /// 清空数据之后回到"认识一下"。
        public var dataWiped: @MainActor () -> Void
        /// 删号、清空时这台设备上关于他的东西：小组件、本机提醒、语音、文件、头像。
        public var eraseLocalData: @MainActor () -> Void
        /// 换到另一个号时扔掉这台设备上的名字、头像、给 Sofy 起的名字（UserAvatarStore）：换上的号连上后服务端发它自己的那份。
        /// 不扔的话上一个号没发上去的改动会被当成新号的发上去。
        public var forgetLocalProfile: @MainActor () -> Void
        /// 这台设备的推送 token（这次启动拿到的），和上次报过的那个（拿不到新的时用它让后端忘掉）。
        public var pushToken: @MainActor () -> String?
        public var lastPushToken: @MainActor () -> String?
        public var pushEnvironment: @MainActor () -> String
        /// 这台设备现在的账号 id。
        public var currentAccount: @MainActor () -> String?
        /// 他的名字、头像、给 Sofy 起的名字（UserAvatarStore）：连上时一次，哪台设备改了再发一次。
        public var applyProfile: @MainActor (WireProfile) -> Void

        public init(signedOut: @escaping @MainActor () -> Void, dataWiped: @escaping @MainActor () -> Void, eraseLocalData: @escaping @MainActor () -> Void,
                    forgetLocalProfile: @escaping @MainActor () -> Void, pushToken: @escaping @MainActor () -> String?,
                    lastPushToken: @escaping @MainActor () -> String?, pushEnvironment: @escaping @MainActor () -> String,
                    currentAccount: @escaping @MainActor () -> String?, applyProfile: @escaping @MainActor (WireProfile) -> Void) {
            self.signedOut = signedOut
            self.dataWiped = dataWiped
            self.eraseLocalData = eraseLocalData
            self.forgetLocalProfile = forgetLocalProfile
            self.pushToken = pushToken
            self.lastPushToken = lastPushToken
            self.pushEnvironment = pushEnvironment
            self.currentAccount = currentAccount
            self.applyProfile = applyProfile
        }
    }

    @ObservationIgnored private let connection: ConnectionController
    @ObservationIgnored private let toast: ToastCenter
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let environment: Environment

    private static let notificationsOffKey = "sofy-notifications-off"

    public init(connection: ConnectionController, toast: ToastCenter, defaults: UserDefaults, environment: Environment) {
        self.connection = connection
        self.toast = toast
        self.defaults = defaults
        self.environment = environment
        notificationsOn = !defaults.bool(forKey: Self.notificationsOffKey)
    }

    // MARK: 通知

    /// 设置里的通知开关。关：告诉后端忘掉这台的推送 token；开：说一声，再把 token 交上去。
    public func setNotifications(_ on: Bool) {
        notificationsOn = on
        defaults.set(!on, forKey: Self.notificationsOffKey)
        guard connection.isLive else { return }
        let lastToken = on ? nil : environment.lastPushToken()
        Task {
            // 没发出去：下次连上 reportNotifications 再说一次。
            await accountLog.attempt("send notification switch") { try await connection.send(.notifications(on: on, token: lastToken)) }
            if on { sendPushToken() }
        }
    }

    /// 连上时：开着就交 token；关着就再说一次关了（关的那次可能没连上，没发出去）。
    public func reportNotifications() {
        if notificationsOn {
            sendPushToken()
        } else {
            connection.post(.notifications(on: false, token: environment.lastPushToken()))
        }
    }

    /// 把这台设备的推送 token 交给后端。每次连上都交一次，token 变了也交。他关了 Sofy 的通知就不交。
    public func sendPushToken() {
        guard notificationsOn, connection.isLive, let token = environment.pushToken() else { return }
        connection.post(.pushToken(token: token, environment: environment.pushEnvironment()))
    }

    // MARK: 账号

    /// 他的名字、头像、给 Sofy 起的名字：连上时一次，哪台设备改了再发一次。
    public func applyProfile(_ profile: WireProfile) {
        environment.applyProfile(profile)
    }

    /// 带暗号登录测试号：他和开发者用同一个号复现问题。
    public func signInTestAccount(code: String) {
        guard let baseURL = connection.baseURL, !code.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        Task {
            do throws(AccountSignIn.Failure) {
                let issued = try await AccountSignIn.testAccount(code: code, baseURL: baseURL)
                adopt(issued, toast: .switchedToTestAccount)
            } catch {
                failed(error, .testAccount)
            }
        }
    }

    /// 退出登录：断开、清掉这台设备上的对话，回到登录页。账号和 Sofy 记得的事都还在，再登录就回来。
    /// 断开前先让这个号忘掉这台的推送 token，不然退出以后它到点的提醒还会推到这台。
    public func signOut() {
        Task {
            if connection.isLive {
                await accountLog.attempt("forget push token on sign out") {
                    try await connection.send(.notifications(on: false, token: environment.lastPushToken()))
                }
            }
            disconnect()
            environment.signedOut()
        }
    }

    /// 退出所有设备：别的手机、电脑、手表的登录全部作废，这台换上后端给的新 token 接着用，对话都在。
    public func signOutEverywhere() {
        guard let baseURL = connection.baseURL, let token = connection.currentToken else { return }
        Task {
            do throws(AccountSignIn.Failure) {
                let issued = try await AccountSignIn.signOutEverywhere(baseURL: baseURL, token: token)
                adopt(issued, toast: .signedOutEverywhere)
            } catch {
                failed(error, .signOutEverywhere)
            }
        }
    }

    /// 删除账号：后端解绑所有登录方式、清空 Sofy 记得的一切，然后回到登录页。删不掉就留在原地说一声。
    public func deleteAccount() {
        guard let baseURL = connection.baseURL, let token = connection.currentToken else { return }
        Task {
            do throws(AccountSignIn.Failure) {
                try await AccountSignIn.deleteAccount(baseURL: baseURL, token: token)
                disconnect()
                environment.eraseLocalData()
                environment.signedOut()
            } catch {
                failed(error, .deleteAccount)
            }
        }
    }

    /// 清空数据，账号留着：先断开，免得清的时候这台设备还在往旧数据里写；后端清完，把这台设备上关于他的也清掉，
    /// 回到"认识一下"，像新号一样重新开始。没清掉就连回去，什么都没动。
    public func wipeData() {
        guard let baseURL = connection.baseURL, let token = connection.currentToken else { return }
        connection.stop()
        Task {
            do throws(AccountSignIn.Failure) {
                try await AccountSignIn.wipeData(baseURL: baseURL, token: token)
                disconnect()
                environment.eraseLocalData()
                environment.dataWiped()
            } catch {
                connection.restart()
                failed(error, .wipeData)
            }
        }
    }

    /// 登录过的号 token 不认了（连接那边已经扔掉了 token）：停掉连接，回登录页。登回同一个身份，数据都还在。
    public func sessionEnded() {
        disconnect()
        environment.signedOut()
    }

    /// 离开首页（退出登录、登录失效）时停掉连接，不然它还在后台重连。
    public func disconnect() {
        clearLocalState()
        connection.stop()
    }

    /// 换上新 token 重新连。换到了另一个号就清掉这台设备上的对话、主控台和资料，从服务端重新同步。
    public func adopt(_ issued: AccountSignIn.Issued, toast message: StoreText) {
        if issued.switched == true {
            clearLocalState()
            environment.forgetLocalProfile()
        }
        connection.switchAccount(token: issued.token)
        onAccountChange(environment.currentAccount())
        toast.show(message)
    }

    /// 账号的请求没成：他自己关掉的不说，别的说一句（后端给了话就说后端的）。
    private func failed(_ error: AccountSignIn.Failure, _ request: StoreText.AccountRequest) {
        guard error != .canceled else { return }
        toast.show(.accountRequestFailed(error, request))
    }
}
