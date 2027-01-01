import CryptoKit
import Foundation
import Security

/// A file in the App Group and an item in the Keychain group that the fixture and the runner are both signed with (S12).
/// Both targets compile this file, so that the two sides cannot differ in anything but their signature.
///
/// What is written is random, and only its checksum leaves here. No group is named in the code: the App Group is made from
/// the bundle id of the fixture, and the Keychain group from that and the team that iOS names.
nonisolated struct SharedStore: Sendable {
    enum Place: Sendable {
        case file, key
    }

    /// Why nothing was written or read, in one word or as an error with its number.
    struct Fault: Error {
        let name: String

        init(_ name: String) { self.name = name }
        init(_ error: any Error) { name = "\((error as NSError).domain):\((error as NSError).code)" }
        init(_ status: OSStatus) { name = "keychain:\(status)" }
    }

    /// The bundle id of the fixture.
    let prefix: String

    /// Writes a new random value in the place of the one that is there, and gives its checksum.
    func write(_ place: Place) throws(Fault) -> String {
        let value = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        switch place {
        case .file:
            let file = try file
            do { try value.write(to: file) } catch { throw Fault(error) }
        case .key:
            let status = try add(value)
            guard status == errSecSuccess else { throw Fault(status) }
        }
        return Self.checksum(value)
    }

    /// The checksum of what lies there.
    func read(_ place: Place) throws(Fault) -> String {
        switch place {
        case .file:
            let file = try file
            do { return Self.checksum(try Data(contentsOf: file)) } catch { throw Fault(error) }
        case .key:
            var query = try item
            query[kSecReturnData] = true
            var found: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &found)
            guard status == errSecSuccess else { throw Fault(status) }
            return Self.checksum(found as? Data ?? Data())
        }
    }

    func remove(_ place: Place) {
        switch place {
        case .file: if let file = try? file { try? FileManager.default.removeItem(at: file) }
        case .key: if let item = try? item { SecItemDelete(item as CFDictionary) }
        }
    }

    /// Nil when the process is not signed with the group.
    var container: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.\(prefix)")
    }

    /// Adds an item to the group of its own that every signed app has. The second value is the team in front of its name.
    static func addToDefaultGroup() -> (status: OSStatus, team: String?) {
        let item: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: "spike.probe"]
        SecItemDelete(item as CFDictionary)
        defer { SecItemDelete(item as CFDictionary) }
        var added: CFTypeRef?
        let status = SecItemAdd(item.merging([kSecValueData: Data([1]), kSecReturnAttributes: true]) { _, new in new } as CFDictionary, &added)
        let group = (added as? [CFString: Any])?[kSecAttrAccessGroup] as? String
        return (status, group?.split(separator: ".").first.map(String.init))
    }

    /// Adds an item to the shared group and takes it away again.
    func addToSharedGroup() -> OSStatus? {
        defer { remove(.key) }
        return try? add(Data([1]))
    }

    private var file: URL {
        get throws(Fault) {
            guard let container else { throw Fault("no_container") }
            return container.appending(path: "spike-share")
        }
    }

    /// What names the item. It always names its group, because a search without one looks through the own group too.
    private var item: [CFString: Any] {
        get throws(Fault) {
            let (status, team) = Self.addToDefaultGroup()
            guard let team else { throw status == errSecSuccess ? Fault("no_team") : Fault(status) }
            return [kSecClass: kSecClassGenericPassword, kSecAttrService: "spike.share", kSecAttrAccessGroup: "\(team).\(prefix).shared"]
        }
    }

    private func add(_ value: Data) throws(Fault) -> OSStatus {
        var item = try item
        SecItemDelete(item as CFDictionary)
        item[kSecValueData] = value
        item[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(item as CFDictionary, nil)
    }

    private static func checksum(_ value: Data) -> String {
        "sum:" + SHA256.hash(data: value).prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}
