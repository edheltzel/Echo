import EckoMenuCore
import SwiftUI

enum Metrics {
    static let width: CGFloat = 340
    static let height: CGFloat = 500
    static let margin: CGFloat = 12
    static let rowHeight: CGFloat = 34
    static let radius: CGFloat = 8
}

struct Card<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content
    @Environment(\.colorSchemeContrast) private var contrast

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.secondary)
                .padding(.leading, 4)
                .accessibilityAddTraits(.isHeader)
            VStack(spacing: 0) {
                content
            }
            .background(.quinary, in: RoundedRectangle(cornerRadius: Metrics.radius))
            .overlay {
                RoundedRectangle(cornerRadius: Metrics.radius)
                    .strokeBorder(contrast == .increased ? AnyShapeStyle(.separator) : AnyShapeStyle(.clear))
            }
        }
        .accessibilityElement(children: .contain)
    }
}

struct Row<Trailing: View>: View {
    let title: String
    var info: String? = nil
    var detail: String? = nil
    var divider = true
    var titleIsLabel = false
    @ViewBuilder let trailing: Trailing

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 4) {
                        Text(title)
                            .lineLimit(1)
                            .accessibilityHidden(titleIsLabel)
                        if let info {
                            Image(systemName: "info.circle")
                                .font(.caption)
                                .foregroundStyle(.tertiary)
                                .help(info)
                                .accessibilityHidden(true)
                        }
                    }
                    if let detail {
                        Text(detail)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .help(detail)
                    }
                }
                Spacer(minLength: 8)
                trailing
            }
            .padding(.horizontal, 10)
            .frame(minHeight: detail == nil ? Metrics.rowHeight : 42)
            if divider {
                Divider().padding(.leading, 10)
            }
        }
    }
}

struct SwitchRow: View {
    let row: MenuPresentation.Switch
    var divider = true
    let toggle: () -> Void

    var body: some View {
        Row(title: row.title, info: row.help, divider: divider, titleIsLabel: true) {
            Toggle(row.title, isOn: Binding(get: { row.on }, set: { _ in toggle() }))
                .toggleStyle(.switch)
                .controlSize(.small)
                .labelsHidden()
                .disabled(!row.enabled)
                .accessibilityLabel(row.title)
                .accessibilityHint(row.help)
        }
        .foregroundStyle(row.enabled ? .primary : .secondary)
    }
}

struct StateDot: View {
    let tone: MenuPresentation.Tone
    var size: CGFloat = 10

    var body: some View {
        Circle()
            .fill(color)
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }

    private var color: Color {
        switch tone {
        case .on: .green
        case .paused: .orange
        case .off: .gray
        case .problem: .red
        }
    }
}
